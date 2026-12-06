package debate

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestArenaProjectsOnlyCommittedPairs(t *testing.T) {
	detail := Detail{
		Debate: Debate{Mode: "standard_4", TopicTitleSnapshot: "辩题", UserStance: "con", CompletedRounds: 2},
		Turns: []Turn{
			{RoundNo: 1, Status: "completed", Messages: []Message{
				{ID: 10, Role: "user", Content: "因为存在证据。例如还有后续。"},
				{ID: 11, Role: "assistant", Content: "需要进一步比较。"},
			}},
			{RoundNo: 2, Status: "failed", Messages: []Message{{ID: 12, Role: "user", Content: "这轮不计入"}}},
			{RoundNo: 3, Status: "completed", Messages: []Message{{ID: 13, Role: "user"}, {ID: 14, Role: "assistant"}}},
		},
	}
	got := projectArena(detail)
	if len(got.Hints) != 4 || len(got.Rounds) != 1 {
		t.Fatalf("unexpected state: %+v", got)
	}
	round := got.Rounds[0]
	if round.ProPercent != 38 || round.UserPoint != "因为存在证据。" || round.UserMessageID != "10" || round.AssistantMessageID != "11" || round.Source != "local" {
		t.Fatalf("unexpected round: %+v", round)
	}
	if again := projectArena(detail); !reflect.DeepEqual(got, again) {
		t.Fatal("repeated reads change the projection")
	}
}

func TestParseNeonDifficultyUsesExplicitChoices(t *testing.T) {
	for _, value := range []struct {
		input string
		valid bool
	}{{"\"varsity\"", true}, {"\"national\"", true}, {"null", false}, {"\"custom\"", false}} {
		_, err := parseCreateRequest(createRequest{TopicID: []byte(`"1"`), UserStance: "pro", Difficulty: []byte(value.input)})
		if (err == nil) != value.valid {
			t.Fatalf("input %s: %v", value.input, err)
		}
	}
}

func TestArenaPracticeCountsOnlyCommittedFakeOutput(t *testing.T) {
	fake, real := "fake", "example-model"
	turns := []Turn{{Status: "failed", ModelName: &fake}, {Status: "completed", ModelName: &real}}
	if hasFakeArenaReply(turns) || !hasRealArenaReply(turns) {
		t.Fatal("failed attempts must not override a committed real reply")
	}
	turns = append(turns, Turn{Status: "completed", ModelName: &fake})
	if !projectArena(Detail{Turns: turns}).Practice {
		t.Fatal("completed Fake output must remain practice")
	}
}

func TestArenaGraphRequiresBothModelAnchors(t *testing.T) {
	start, end := 0, 2
	item := func(role, message, category string) AnnotationItemDTO {
		return AnnotationItemDTO{
			Category: category, Label: "批注", Reason: "理由", Improvement: "改进", Role: role, TurnNo: 1,
			Anchor: Anchor{MessageID: message, Quote: "原句", Resolved: true, StartCP: &start, EndCP: &end},
		}
	}
	items := []AnnotationItemDTO{
		item("user", "10", AnnotationStrength), item("assistant", "11", AnnotationOpponentWeakness),
	}
	payload, err := json.Marshal(map[string]any{"items": items})
	if err != nil {
		t.Fatal(err)
	}
	body, model := string(payload), "fake"
	record := &TurnAnnotation{Status: AnnotationCompleted, ContentJSON: &body, ModelName: &model}
	batches := []AnnotationBatch{{Turn: Turn{RoundNo: 1}, Annotation: record}}
	view := arenaState{Rounds: []arenaRound{{
		RoundNo: 1, Source: "local", GraphSource: "local", UserMessageID: "10", AssistantMessageID: "11",
	}}}
	applyArenaGraph(&view, batches)
	if got := view.Rounds[0].GraphSource; got != "local" {
		t.Fatalf("Fake mislabeled: %s", got)
	}
	model = "example-model"
	applyArenaGraph(&view, batches)
	if got := view.Rounds[0]; got.GraphSource != "ai" || got.UserPoint != "原句" || got.AssistantPoint != "原句" || got.Source != "local" {
		t.Fatalf("unexpected real annotation projection %+v", got)
	}
}

func TestArenaPointExcerptSkipsOpeningPleasantries(t *testing.T) {
	cases := map[string]string{
		"谢谢主席，各位评委，大家好。我方认为人工智能应进入课堂。":    "我方认为人工智能应进入课堂。",
		"对方辩友你好！我方先说判断标准。":                "我方先说判断标准。",
		"感谢对方辩友的精彩发言。证据应当可以核对。":           "证据应当可以核对。",
		"因为存在证据。例如还有后续。":                  "因为存在证据。",
		"对方辩友，大家好。我方认为课堂使用需要清晰边界。":        "我方认为课堂使用需要清晰边界。",
		"正方辩友，大家好。证据必须能够被独立核对。":           "证据必须能够被独立核对。",
		"尊敬的评委，对方辩友，大家好。主持人好，首先应当明确判断标准。": "首先应当明确判断标准。",
		"对方辩友，大家好。":                       "",
	}
	for input, want := range cases {
		if got := pointExcerpt(input); got != want {
			t.Fatalf("pointExcerpt(%q)=%q, want %q", input, got, want)
		}
	}
}

func TestArenaClashOutputValidation(t *testing.T) {
	valid := `{"title":"证据能否支撑结论","user_point":"我方认为现有数据足以支持课堂使用","assistant_point":"对方认为缺少长期对照研究","status":"激烈胶着"}`
	clash, ok := parseArenaClashOutput("```json\n" + valid + "\n```")
	if !ok || clash.Title != "证据能否支撑结论" || clash.Status != "激烈胶着" {
		t.Fatalf("valid clash rejected: %+v", clash)
	}
	for _, raw := range []string{
		`{"title":"` + strings.Repeat("长", 25) + `","user_point":"我方","assistant_point":"对方","status":"激烈胶着"}`,
		`{"title":"焦点","user_point":"` + strings.Repeat("长", 91) + `","assistant_point":"对方","status":"激烈胶着"}`,
		`{"title":"焦点","user_point":"我方","assistant_point":"对方","status":"未知态势"}`,
		`{"title":"焦点","user_point":"我方"}`,
	} {
		if _, ok := parseArenaClashOutput(raw); ok {
			t.Fatalf("invalid clash accepted: %s", raw)
		}
	}
}

func TestArenaClashSingleflightDeduplicatesConcurrentCalls(t *testing.T) {
	service := NewService(nil, nil, NewGate(nil))
	const workers = 16
	started := make(chan struct{})
	release := make(chan struct{})
	var startedOnce sync.Once
	var calls int
	var mu sync.Mutex
	results := make(chan arenaClashCallResult, workers)
	for i := 0; i < workers; i++ {
		go func() {
			results <- service.withArenaClashSingleflight(context.Background(), 7, 2, func() arenaClashCallResult {
				mu.Lock()
				calls++
				mu.Unlock()
				startedOnce.Do(func() { close(started) })
				<-release
				return arenaClashCallResult{Clash: arenaClash{RoundNo: 2, Title: "焦点"}, Valid: true}
			})
		}()
	}
	<-started
	deadline := time.Now().Add(2 * time.Second)
	for {
		service.arenaClashMu.Lock()
		call := service.arenaClashCalls[arenaClashKey{DebateID: 7, RoundNo: 2}]
		waiters := 0
		if call != nil {
			waiters = call.waiters
		}
		service.arenaClashMu.Unlock()
		if waiters == workers-1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待全部并发协程进入 singleflight 超时: waiters=%d/%d", waiters, workers-1)
		}
		time.Sleep(time.Millisecond)
	}
	close(release)
	for i := 0; i < workers; i++ {
		result := <-results
		if result.Err != nil || !result.Valid || result.Clash.Title != "焦点" {
			t.Fatalf("singleflight 结果异常: %+v", result)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if calls != 1 {
		t.Fatalf("并发交锋生成应只执行一次模型调用，实际 %d", calls)
	}
}

func TestArenaProjectionProvidesFallbackClashLabels(t *testing.T) {
	detail := Detail{
		Debate: Debate{Mode: "standard_4", TopicTitleSnapshot: "人工智能是否会取代教师", UserStance: "pro", CompletedRounds: 1},
		Turns: []Turn{{RoundNo: 1, Status: "completed", Messages: []Message{
			{ID: 1, Role: "user", Content: "谢谢主席，我方认为不会取代教师。"},
			{ID: 2, Role: "assistant", Content: "对方辩友你好，教师角色会被重构。"},
		}}},
	}
	round := projectArena(detail).Rounds[0]
	if round.ClashTitle == "" || len([]rune(round.ClashTitle)) > 24 || round.ClashStatus == "" {
		t.Fatalf("fallback clash labels missing: %+v", round)
	}
	if round.UserPoint != "我方认为不会取代教师。" || round.AssistantPoint != "教师角色会被重构。" {
		t.Fatalf("pleasantries not removed: %+v", round)
	}
}

func TestArenaTeammateScalesTaskByDifficultyAndCupStage(t *testing.T) {
	cases := []struct {
		name        string
		difficulty  string
		cupStage    string
		rangeText   string
		requirement string
	}{
		{name: "入门难度", difficulty: "beginner", rangeText: "350 至 550 字", requirement: "便于用户逐句修改"},
		{name: "初赛赛段", cupStage: "prelim", rangeText: "350 至 550 字", requirement: "便于用户逐句修改"},
		{name: "校队难度", difficulty: "varsity", rangeText: "600 至 850 字", requirement: "判准拆解、双层论点与例证方向"},
		{name: "复赛赛段", cupStage: "quarter", rangeText: "600 至 850 字", requirement: "判准拆解、双层论点与例证方向"},
		{name: "国赛难度", difficulty: "national", rangeText: "850 至 1150 字", requirement: "追问举证责任"},
		{name: "半决赛赛段", cupStage: "semi", rangeText: "850 至 1150 字", requirement: "追问举证责任"},
		{name: "决赛赛段优先", difficulty: "national", cupStage: "final", rangeText: "1000 至 1350 字", requirement: "连环归谬"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			task := arenaTeammateTask(tc.difficulty, tc.cupStage, "攻辩", "正方")
			for _, want := range []string{
				"当前轮赛段角色为攻辩",
				"完整 transcript",
				tc.rangeText,
				tc.requirement,
				"不得出现英文 user 或 assistant",
			} {
				if !strings.Contains(task, want) {
					t.Fatalf("队友任务缺少 %q:\n%s", want, task)
				}
			}
			if strings.Contains(task, "[可替换：") {
				t.Fatal("队友任务不应强制空白占位符")
			}
		})
	}
}

// 队友草稿必须落在 PRD D3 的 +20% 硬上限内，超长时按句末标点收束。
func TestArenaTeammateDraftHardLimit(t *testing.T) {
	cases := []struct {
		difficulty string
		cupStage   string
		soft       int
		hard       int
	}{
		{difficulty: "beginner", soft: 280, hard: 660},
		{cupStage: "prelim", soft: 280, hard: 660},
		{cupStage: "quarter", soft: 480, hard: 1020},
		{difficulty: "national", soft: 680, hard: 1380},
		{cupStage: "semi", soft: 680, hard: 1380},
		{cupStage: "final", soft: 800, hard: 1620},
	}
	for _, tc := range cases {
		soft, hard := arenaTeammateRange(tc.difficulty, tc.cupStage)
		if soft != tc.soft || hard != tc.hard {
			t.Fatalf("range %q/%q = %d-%d, want %d-%d", tc.difficulty, tc.cupStage, soft, hard, tc.soft, tc.hard)
		}
	}

	text := strings.Repeat("这是一句用于测试的完整发言。", 200)
	clamped := clampArenaTeammateDraft(text, 1620)
	if n := len([]rune(clamped)); n > 1620 {
		t.Fatalf("clamp 后仍超长: %d", n)
	}
	if !strings.HasSuffix(clamped, "。") {
		t.Fatalf("应在句末标点收束: %q", clamped)
	}
	if len([]rune(clamped)) < 1500 {
		t.Fatalf("clamp 过度截断: %d", len([]rune(clamped)))
	}
	if short := "短草稿。"; clampArenaTeammateDraft(short, 1620) != short {
		t.Fatal("未超长的草稿不应改写")
	}
}

func TestArenaTeammatePayloadUsesFullCommittedTranscript(t *testing.T) {
	detail := Detail{
		Debate: Debate{
			Mode: "standard_4", TopicTitleSnapshot: "是否应当延长图书馆开放时间",
			UserStance: "con", Difficulty: "national", CupStage: "semi", CompletedRounds: 2,
		},
		Turns: []Turn{
			{RoundNo: 1, Status: "completed", Messages: []Message{
				{Role: "user", Content: "反方第一轮完整发言：先回应资源分配，再说明管理成本。"},
				{Role: "assistant", Content: "正方第一轮完整发言：延长开放能保障学习机会。"},
			}},
			{RoundNo: 2, Status: "completed", Messages: []Message{
				{Role: "user", Content: "反方第二轮完整发言：公平不等于无限延时。"},
				{Role: "assistant", Content: "正方第二轮完整发言：可以分时段延长。"},
			}},
			{RoundNo: 3, Status: "failed", Messages: []Message{
				{Role: "user", Content: "失败轮不应进入上下文。"},
			}},
		},
	}
	payload := arenaTeammatePayloadFor(detail, "反方", "回应对方的资源论")
	if payload.RoundNo != 3 || payload.RoundRole != "自由交锋" || payload.Difficulty != "national" || payload.CupStage != "semi" {
		t.Fatalf("unexpected teammate payload metadata: %+v", payload)
	}
	if len(payload.Transcript) != 2 {
		t.Fatalf("complete transcript should include only two committed rounds: %+v", payload.Transcript)
	}
	if payload.Transcript[0].RoundNo != 1 ||
		payload.Transcript[0].ProSpeech != "正方第一轮完整发言：延长开放能保障学习机会。" ||
		payload.Transcript[0].ConSpeech != "反方第一轮完整发言：先回应资源分配，再说明管理成本。" {
		t.Fatalf("first round sides were not preserved verbatim: %+v", payload.Transcript[0])
	}
	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"反方第一轮完整发言：先回应资源分配，再说明管理成本。",
		"正方第一轮完整发言：延长开放能保障学习机会。",
		"反方第二轮完整发言：公平不等于无限延时。",
		"正方第二轮完整发言：可以分时段延长。",
	} {
		if !strings.Contains(string(data), want) {
			t.Fatalf("payload omitted full speech %q: %s", want, data)
		}
	}
	if strings.Contains(string(data), "失败轮不应进入上下文") || strings.Contains(string(data), `"opponent"`) {
		t.Fatalf("payload retained failed round or stale opponent summary: %s", data)
	}
}

func TestArenaTeammateConProFirstKeepsChronologicalSpeechOrder(t *testing.T) {
	opening := "正方一辩开篇：延长开放能保障学习机会。"
	detail := Detail{
		Debate: Debate{Mode: "standard_4", UserStance: "con", ProSpeaksFirst: true, CompletedRounds: 1, OpeningStatus: "completed", OpeningContent: &opening},
		Turns: []Turn{{RoundNo: 1, Status: "completed", Messages: []Message{
			{Role: "user", Content: "反方一辩：公平不等于无限延时。"},
			{Role: "assistant", Content: "正方二辩：可以分时段延长。"},
		}}},
	}
	payload := arenaTeammatePayloadFor(detail, "反方", "回应对方")
	if len(payload.Transcript) != 1 || len(payload.Transcript[0].Speeches) != 3 {
		t.Fatalf("expected opening and two chronological speeches: %+v", payload.Transcript)
	}
	speeches := payload.Transcript[0].Speeches
	wantLabels := []string{"正方一辩（对方）", "反方1辩（我方）", "正方2辩（对方）"}
	wantContent := []string{opening, "反方一辩：公平不等于无限延时。", "正方二辩：可以分时段延长。"}
	for i := range speeches {
		if speeches[i].Label != wantLabels[i] || speeches[i].Content != wantContent[i] {
			t.Fatalf("speech %d order mismatch: %+v", i, speeches)
		}
	}
}

func TestArenaTeammateTaskPinsOurStance(t *testing.T) {
	task := arenaTeammateTask("beginner", "prelim", "攻辩", "反方")
	for _, want := range []string{"【反方】", "正方固定主张前半项", "坚定维护我方观点", "严禁立场反转", "自然口语化"} {
		if !strings.Contains(task, want) {
			t.Fatalf("teammate task missing stance guard %q: %s", want, task)
		}
	}
	if strings.Contains(task, "[可替换：") {
		t.Fatalf("teammate task should not require placeholder: %s", task)
	}
}

func TestArenaRoundRoleUsesCurrentMode(t *testing.T) {
	for round, want := range []string{"立论", "攻辩", "自由交锋", "结辩"} {
		if got := arenaRoundRole("standard_4", round+1); got != want {
			t.Fatalf("round %d role = %q, want %q", round+1, got, want)
		}
	}
}
