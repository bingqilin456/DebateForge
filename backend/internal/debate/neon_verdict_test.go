package debate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

func TestNeonSeatErrorCode(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want string
	}{
		{"成功", nil, ""},
		{"席位不存在", ErrNotFound, "not_found"},
		{"每日额度用尽", retry(codeDailyQuotaExhausted, time.Hour), "model_unavailable"},
		{"并发占用", retry(codeGenerationBusy, time.Second), "model_unavailable"},
		{"分钟限流", retry(codeRateLimited, time.Second), "model_unavailable"},
		{"模型超时", &ai.Error{Code: ai.CodeModelTimeout}, "model_timeout"},
		{"模型取消", &ai.Error{Code: ai.CodeModelCanceled}, "generation_cancelled"},
		{"供应商不可用", &ai.Error{Code: ai.CodeModelUnavailable}, "model_unavailable"},
		{"数据库不可用", dependency(errors.New("db down"), false), "dependency_unavailable"},
		{"上下文超时", context.DeadlineExceeded, "model_timeout"},
		{"上下文取消", context.Canceled, "generation_cancelled"},
		{"未知模型错误", errors.New("boom"), "model_error"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := neonSeatErrorCode(tc.err); got != tc.want {
				t.Fatalf("neonSeatErrorCode(%v) = %q，期望 %q", tc.err, got, tc.want)
			}
		})
	}
}

func TestNeonVerdictPartialAndSettledScore(t *testing.T) {
	high := []float64{100, 80, 60, 80, 80}
	low := []float64{20, 20, 20, 20, 20}
	now := time.Now()
	view := neonVerdict{Seats: []neonVerdictSeat{
		{Status: "completed", Source: "ai", User: high, Assistant: low},
		{Status: "completed", Source: "ai", User: high, Assistant: low},
		{Status: "generating", Source: "ai", Lease: now.Add(-time.Second)},
	}}
	view.refresh(now)
	if view.Status != "partial" || view.Score.Source != "ai" || view.Score.UserTotal != 80 || view.Score.Outcome != "win" {
		t.Fatalf("unexpected partial verdict: %+v, score=%+v", view, view.Score)
	}
	delta := 16
	view.EloDelta = &delta
	view.Seats[2] = neonVerdictSeat{Status: "completed", Source: "ai", User: low, Assistant: high}
	view.refresh(now)
	if view.Status != "completed" || view.Score.Outcome != "win" || view.Score.UserTotal != 80 || *view.EloDelta != 16 {
		t.Fatalf("retry overwrote settled score: %+v", view)
	}
}

func TestNeonVerdictDemoSeatDoesNotInfluenceRealScore(t *testing.T) {
	high := []float64{80, 80, 80, 80, 80}
	low := []float64{20, 20, 20, 20, 20}
	view := neonVerdict{Seats: []neonVerdictSeat{
		{Status: "completed", Source: "ai", User: high, Assistant: low},
		{Status: "completed", Source: "local", User: low, Assistant: high},
	}}
	view.refresh(time.Now())
	if view.Score.Source != "ai" || view.Score.Outcome != "win" {
		t.Fatalf("demo vote influenced score: %+v", view.Score)
	}
}

func TestNeonJudgeRejectsInvalidScore(t *testing.T) {
	ok := `{"user":[1,2,3,4,5],"assistant":[6,7,8,9,10],"reason":"依据"}`
	if _, err := parseNeonJudgeOutput(ok); err != nil {
		t.Fatal(err)
	}
	if _, err := parseNeonJudgeOutput("```json\n" + ok + "\n```"); err != nil {
		t.Fatalf("fenced judge output rejected: %v", err)
	}
	for _, raw := range []string{`{"user":[1,2,3,4,101],"assistant":[6,7,8,9,10],"reason":"依据"}`,
		`{"user":[1,2,3,4,null],"assistant":[6,7,8,9,10],"reason":"依据"}`} {
		if _, err := parseNeonJudgeOutput(raw); err == nil {
			t.Fatalf("invalid score accepted: %s", raw)
		}
	}
}

// DeepSeek 真实回复可能附带 winner 等额外字段，或把分数写成 "78"；
// 容忍包装与数字字符串，但维度数量、0–100 范围和理由长度仍必须严格。
func TestNeonJudgeOutputToleratesRealProviderWrappers(t *testing.T) {
	cases := []string{
		`{"user":[82,76,88,70,90],"assistant":[80,74,85,72,88],"reason":"双方论证清楚。","winner":"user"}`,
		`{"user":["82","76","88","70","90"],"assistant":["80","74","85","72","88"],"reason":"双方论证清楚。"}`,
		"```json\n{\"user\":[82,76,88,70,90],\"assistant\":[80,74,85,72,88],\"reason\":\"双方论证清楚。\"}\n```",
		`{"user":{"逻辑严密性":82,"论据充分度":76,"临场反击力":88,"价值升华":70,"表达感染力":90},"assistant":{"逻辑严密性":80,"论据充分度":74,"临场反击力":85,"价值升华":72,"表达感染力":88},"reason":"对象形态也常见。"}`,
	}
	for _, raw := range cases {
		output, err := parseNeonJudgeOutput(raw)
		if err != nil {
			t.Fatalf("真实模型包装被拒绝: %v (%s)", err, raw)
		}
		if len(output.User) != 5 || len(output.Assistant) != 5 || output.User[0] != 82 {
			t.Fatalf("分数解析错误: %+v", output)
		}
	}
	for _, raw := range []string{
		`{"user":[82,76,88,70],"assistant":[80,74,85,72,88],"reason":"缺一维"}`,
		`{"user":["高","中","低","高","中"],"assistant":[80,74,85,72,88],"reason":"非数字"}`,
		`{"user":[82,76,88,70,90],"assistant":[80,74,85,72,88],"reason":""}`,
	} {
		if _, err := parseNeonJudgeOutput(raw); err == nil {
			t.Fatalf("非法裁判输出被接受: %s", raw)
		}
	}
}

// 实际 DeepSeek 裁决理由会略超出 300 字提示，315 字必须接受；真正跑题的
// 超长整段则要拦下，避免把无关长文写进裁决。
func TestNeonJudgeReasonLengthTolerance(t *testing.T) {
	build := func(n int) string {
		reason := strings.Repeat("论", n)
		return `{"user":[82,76,88,70,90],"assistant":[80,74,85,72,88],"reason":"` + reason + `"}`
	}
	if _, err := parseNeonJudgeOutput(build(315)); err != nil {
		t.Fatalf("315 字理由被拒绝: %v", err)
	}
	if _, err := parseNeonJudgeOutput(build(501)); err == nil {
		t.Fatal("超长理由未被拒绝")
	}
}

func TestExtractJSONObjectStripsFencesAndKeepsNestedBraces(t *testing.T) {
	raw := "以下是结果：\n```json\n{\"reason\":\"含 {大括号} 与 \\\"引号\\\" 的文本\",\"ok\":true}\n```\n请查收。"
	object, ok := extractJSONObject(raw)
	if !ok || object != `{"reason":"含 {大括号} 与 \"引号\" 的文本","ok":true}` {
		t.Fatalf("unexpected extraction: %q, %v", object, ok)
	}
	if _, ok := extractJSONObject("没有对象"); ok {
		t.Fatal("text without object accepted")
	}
	prose := "说明里写了 {不是 JSON}，真正结果如下：```json\n{\"ok\":true}\n```"
	if object, ok := extractJSONObject(prose); !ok || object != `{"ok":true}` {
		t.Fatalf("prose braces confused extraction: %q, %v", object, ok)
	}
}

// 部分席位失败时只展示分数，不能把不完整裁判团的结论写进杯赛 ELO。
func TestNeonVerdictSettleOnlyWhenPanelComplete(t *testing.T) {
	model := "deepseek-chat"
	detail := Detail{
		Debate: Debate{Mode: string(ai.ModeStandard4), CompletedRounds: 1, Status: "completed"},
		Turns:  []Turn{{RoundNo: 1, Status: "completed", ModelName: &model}},
	}
	score := &neonVerdictScore{Source: "ai", UserTotal: 80, AssistantTotal: 70, Outcome: "win"}
	partial := neonVerdict{Status: "partial", Score: score}
	if neonVerdictSettleable(partial, detail) {
		t.Fatal("部分席位的裁决被结算")
	}
	complete := neonVerdict{Status: "completed", Score: score}
	if !neonVerdictSettleable(complete, detail) {
		t.Fatal("完整三席裁决未结算")
	}
	delta := 0
	settled := neonVerdict{Status: "completed", Score: score, EloDelta: &delta}
	if neonVerdictSettleable(settled, detail) {
		t.Fatal("已结算裁决被重复结算")
	}
	practice := detail
	practice.Debate.Practice = true
	if neonVerdictSettleable(complete, practice) {
		t.Fatal("练习局被结算 ELO")
	}
	fake := detail
	fakeModel := "fake"
	fake.Turns = []Turn{{RoundNo: 1, Status: "completed", ModelName: &fakeModel}}
	if neonVerdictSettleable(complete, fake) {
		t.Fatal("演示兜底对局被结算 ELO")
	}
}

func TestNeonVerdictPromptUsesBlindChineseSideLabels(t *testing.T) {
	for _, tc := range []struct {
		stance   string
		userSide string
		aiSide   string
	}{
		{stance: "pro", userSide: "正方", aiSide: "反方"},
		{stance: "con", userSide: "反方", aiSide: "正方"},
	} {
		detail := Detail{
			Debate: Debate{TopicTitleSnapshot: "是否应当延长图书馆开放时间", UserStance: tc.stance},
			Turns: []Turn{{RoundNo: 1, Messages: []Message{
				{Role: "user", Content: "第一段发言。"},
				{Role: "assistant", Content: "第二段发言。"},
			}}},
		}
		data := neonVerdictPromptDataFor(detail, "论据")
		if len(data.Transcript) != 2 {
			t.Fatalf("stance=%s transcript = %+v", tc.stance, data.Transcript)
		}
		if data.Transcript[0].Side != tc.userSide || data.Transcript[0].Content != "第一段发言。" {
			t.Fatalf("user transcript lost side labels: %+v", data.Transcript[0])
		}
		if data.Transcript[1].Side != tc.aiSide || data.Transcript[1].Content != "第二段发言。" {
			t.Fatalf("assistant transcript lost side labels: %+v", data.Transcript[1])
		}
		raw, err := json.Marshal(data)
		if err != nil {
			t.Fatal(err)
		}
		for _, forbidden := range []string{"user_side", "ai_side", "我方", "AI 对手"} {
			if strings.Contains(string(raw), forbidden) {
				t.Fatalf("盲审输入泄露了身份标识 %q: %s", forbidden, string(raw))
			}
		}
	}
	for _, want := range []string{
		"盲审",
		"严禁以字数篇幅长短",
		"分点更工整",
		"AI 模板",
		"凝练犀利、直击前提",
		"真实攻防有效性与说服力",
		"必须使用「正方」「反方」指代双方",
		"严禁出现英文 user、assistant",
	} {
		if !strings.Contains(neonVerdictJudgeRubric, want) {
			t.Fatalf("裁判系统提示词缺少约束 %q:\n%s", want, neonVerdictJudgeRubric)
		}
	}
	blindJSON := `{"pro":[88,86,84,82,80],"con":[79,78,77,76,75],"reason":"正方立论更稳。"}`
	proOut, err := parseNeonJudgeOutputForStance(blindJSON, "pro")
	if err != nil || proOut.User[0] != 88 || proOut.Assistant[0] != 79 {
		t.Fatalf("pro stance mapping failed: %+v err=%v", proOut, err)
	}
	conOut, err := parseNeonJudgeOutputForStance(blindJSON, "con")
	if err != nil || conOut.User[0] != 79 || conOut.Assistant[0] != 88 {
		t.Fatalf("con stance mapping failed: %+v err=%v", conOut, err)
	}
}

func TestNeonVerdictPromptSharesTranscriptPrefixAcrossSeats(t *testing.T) {
	detail := Detail{
		Debate: Debate{TopicTitleSnapshot: "题目", UserStance: "pro"},
		Turns: []Turn{{RoundNo: 1, Messages: []Message{
			{Role: "user", Content: "正方发言。"},
			{Role: "assistant", Content: "反方发言。"},
		}}},
	}
	first, err := json.Marshal(neonVerdictPromptDataFor(detail, "逻辑严密性"))
	if err != nil {
		t.Fatal(err)
	}
	second, err := json.Marshal(neonVerdictPromptDataFor(detail, "证据充分度"))
	if err != nil {
		t.Fatal(err)
	}
	marker := []byte(`,"judge_focus":`)
	firstAt, secondAt := bytes.Index(first, marker), bytes.Index(second, marker)
	if firstAt < 0 || secondAt < 0 || firstAt != secondAt {
		t.Fatalf("judge_focus 应位于相同 transcript 前缀之后: %s / %s", first, second)
	}
	if string(first[:firstAt]) != string(second[:secondAt]) {
		t.Fatalf("不同席位的共享前缀不一致: %s / %s", first, second)
	}
	if string(first[firstAt:]) == string(second[secondAt:]) {
		t.Fatal("席位关注点差异必须保留在共享前缀之后")
	}
}

func TestNeonVerdictPromptPlacesCompletedOpeningFirst(t *testing.T) {
	opening := "正方一辩开篇立论。"
	detail := Detail{Debate: Debate{
		UserStance: "con", OpeningStatus: "completed", OpeningContent: &opening,
	}, Turns: []Turn{{RoundNo: 1, Messages: []Message{
		{Role: "user", Content: "反方回应。"},
		{Role: "assistant", Content: "正方二辩回应。"},
	}}}}
	data := neonVerdictPromptDataFor(detail, "逻辑")
	if len(data.Transcript) != 3 {
		t.Fatalf("transcript=%+v", data.Transcript)
	}
	first := data.Transcript[0]
	if first.RoundNo != 1 || first.Side != "正方" || first.Content != opening {
		t.Fatalf("opening must be first transcript entry: %+v", first)
	}
}
