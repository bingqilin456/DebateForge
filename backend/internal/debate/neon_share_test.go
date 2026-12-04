package debate

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

func TestNeonSharedReportRedactsPrivateModelConfigurationAndExportsSavedText(t *testing.T) {
	verdict := neonVerdict{
		Score: &neonVerdictScore{UserTotal: 75, AssistantTotal: 70, Outcome: "win", Source: "ai"},
		Seats: []neonVerdictSeat{{Status: "completed", Source: "ai", Reason: "论据扎实", ModelAlias: "private-alias", ModelID: "private-id", JudgeName: "private-name"}, {Status: "failed", Reason: "private-failure"}},
	}
	report := newNeonReport(
		Detail{Debate: Debate{TopicTitleSnapshot: "校园议题", UserStance: "con"}, Turns: []Turn{
			{RoundNo: 1, Status: "completed", ClientRequestID: "secret-request", Messages: []Message{{Role: "user", Content: "原始辩词"}, {Role: "assistant", Content: "反驳辩词"}}},
			{RoundNo: 2, Status: "failed", Messages: []Message{{Role: "user", Content: "private-draft"}}},
		}},
		&ai.Review{KeyIssues: []ai.ReviewText{{Text: "关键争点", Quote: &ai.ReviewQuote{MessageID: "private-message"}}}},
		nil,
		verdict,
		[]AnnotationItemDTO{{TurnNo: 1, Role: "user", Label: "我方亮点", Reason: "原话清晰"}},
	)
	payload, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	for _, private := range []string{"private-", "secret-request"} {
		if strings.Contains(string(payload), private) {
			t.Fatalf("public DTO leaked %s: %s", private, payload)
		}
	}
	text := renderNeonReportMarkdown(report)
	for _, saved := range []string{"校园议题", "反方", "原始辩词", "反驳辩词", "关键争点", "论据扎实", "原话清晰", "75"} {
		if !strings.Contains(text, saved) {
			t.Errorf("saved text missing in Markdown: %s", saved)
		}
	}
	if strings.Contains(text, "private-") {
		t.Fatalf("export leaked private content: %s", text)
	}
}

func TestNeonSharedReportStructuredGroupsSeatsAndCategories(t *testing.T) {
	verdict := neonVerdict{
		Score: &neonVerdictScore{UserTotal: 80, AssistantTotal: 70, Outcome: "win", Source: "ai"},
		Seats: []neonVerdictSeat{{
			Status: "completed", JudgeName: "逻辑主审", Role: "逻辑严密性", Reason: "前提拆解更完整",
			User: []float64{80, 82, 78, 80, 80}, Assistant: []float64{70, 72, 68, 70, 70},
		}},
	}
	summary := &ai.Summary{
		Strengths:   []ai.SummaryPoint{{RoundNo: 1, Point: "回应直接", Reason: "先复述再反驳"}},
		Issues:      []ai.SummaryPoint{{RoundNo: 2, Point: "证据单薄", Reason: "缺少可核对来源"}},
		Suggestions: []ai.SummarySuggestion{{RoundNo: 2, Action: "补证据", Example: "引用公开统计"}},
	}
	report := newNeonReport(
		Detail{Debate: Debate{TopicTitleSnapshot: "校园议题", UserStance: "pro"}},
		nil, summary, verdict,
		[]AnnotationItemDTO{{TurnNo: 1, Role: "user", Label: "论据不足", Category: ai.AnnotationInsufficientSupport, Anchor: Anchor{Quote: "原句"}}},
	)
	if len(report.Annotations) != 1 || report.Annotations[0].Category != ai.AnnotationInsufficientSupport {
		t.Fatalf("annotation category missing: %+v", report.Annotations)
	}
	if report.SummaryGroups == nil || len(report.SummaryGroups.Strengths) != 1 || report.SummaryGroups.Strengths[0].Title != "回应直接" ||
		report.SummaryGroups.Strengths[0].Detail != "先复述再反驳" || len(report.SummaryGroups.Suggestions) != 1 {
		t.Fatalf("summary groups missing: %+v", report.SummaryGroups)
	}
	if len(report.JudgeSeats) != 1 || report.JudgeSeats[0].Name != "逻辑主审" || report.JudgeSeats[0].Role != "逻辑严密性" ||
		report.JudgeSeats[0].UserTotal != 80 || report.JudgeSeats[0].AssistantTotal != 70 || report.JudgeSeats[0].Outcome != "win" {
		t.Fatalf("judge seats missing: %+v", report.JudgeSeats)
	}
	payload, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{`"category"`, `"summary_groups"`, `"judge_seats"`, `"user_total"`, `"assistant_total"`} {
		if !strings.Contains(string(payload), field) {
			t.Fatalf("structured field %s missing: %s", field, payload)
		}
	}
}

func TestNeonSharedReportLegacyBackfillOnlyAddsNewFields(t *testing.T) {
	old := neonPublicReport{
		Feedback: []string{"保留的旧评语"},
		Annotations: []neonReportAnnotation{
			{Round: 1, Side: "user", Label: "论据不足", Quote: "原句"},
			{Round: 2, Side: "assistant", Label: "对方亮点", Quote: "对方原句", Category: "strength"},
		},
	}
	fresh := neonPublicReport{
		SummaryGroups: &neonReportSummaryGroups{Strengths: []neonReportSummaryItem{{Title: "亮点", Detail: "理由"}}},
		JudgeSeats:    []neonReportJudgeSeat{{Name: "证据裁判", Role: "论据充分度"}},
		Annotations: []neonReportAnnotation{
			{Round: 1, Side: "user", Label: "论据不足", Quote: "原句", Category: "insufficient_support"},
			{Round: 2, Side: "assistant", Label: "对方亮点", Quote: "对方原句", Category: "strength"},
		},
	}
	mergeNeonReportLegacy(&old, fresh)
	if len(old.Feedback) != 1 || old.Feedback[0] != "保留的旧评语" {
		t.Fatalf("old feedback overwritten: %+v", old.Feedback)
	}
	if old.Annotations[0].Category != "insufficient_support" || old.Annotations[1].Category != "strength" {
		t.Fatalf("annotation categories not backfilled: %+v", old.Annotations)
	}
	if old.SummaryGroups == nil || len(old.JudgeSeats) != 1 {
		t.Fatalf("structured fields not backfilled: %+v", old)
	}
}

func TestNeonSharedReportBackfillsLateVerdictAndScore(t *testing.T) {
	old := neonPublicReport{
		Feedback: []string{"保留的旧评语"},
		SummaryGroups: &neonReportSummaryGroups{
			Strengths: []neonReportSummaryItem{{Title: "旧优点", Detail: "旧依据"}},
		},
	}
	if !neonReportNeedsBackfill(old) {
		t.Fatal("缺少 score 的已发布快照应触发只读补齐")
	}
	score := &neonVerdictScore{User: [5]float64{80, 80, 80, 80, 80}, Assistant: [5]float64{70, 70, 70, 70, 70}, UserTotal: 80, AssistantTotal: 70, Outcome: "win", Source: "ai"}
	fresh := neonPublicReport{
		Score:         score,
		JudgeSeats:    []neonReportJudgeSeat{{Name: "逻辑主审", Role: "逻辑严密性", UserTotal: 80, AssistantTotal: 70, Outcome: "win"}},
		JudgeComments: []string{"正方标准更清楚"},
		SummaryGroups: &neonReportSummaryGroups{
			Strengths: []neonReportSummaryItem{{Title: "新优点", Detail: "新依据"}},
		},
	}
	mergeNeonReportLegacy(&old, fresh)
	if old.Score != score || len(old.JudgeSeats) != 1 || len(old.JudgeComments) != 1 {
		t.Fatalf("late verdict not backfilled: %+v", old)
	}
	if old.SummaryGroups == nil || old.SummaryGroups.Strengths[0].Title != "旧优点" {
		t.Fatal("existing summary groups must not be overwritten")
	}
	complete := neonPublicReport{Score: score, JudgeSeats: []neonReportJudgeSeat{{Name: "裁判"}}, SummaryGroups: &neonReportSummaryGroups{}}
	if neonReportNeedsBackfill(complete) {
		t.Fatal("完整快照不应触发补齐")
	}
}

func TestNeonSharePublicSummaryMetadataAndOpponentFallback(t *testing.T) {
	nickname, difficulty, stance, style := "辩手甲", "national", "con", "aggressive"
	seal, snapshot, report := "甲", "", `{"score":{"user":[],"assistant":[],"user_total":82.5,"assistant_total":79,"outcome":"win","source":"ai"}}`
	row := neonPublicReportMetaRow{
		ShareID: "share-1", Title: "校园议题", PublishedAt: time.Date(2026, 11, 30, 12, 0, 0, 0, time.FixedZone("CST", 8*3600)),
		OwnerID: 42, Difficulty: &difficulty, UserStance: &stance, AIStyle: &style,
		OpponentSnapshot: &snapshot, Nickname: &nickname, AvatarSeal: &seal, Report: &report,
	}
	got := row.summary()
	if got.AuthorID != "42" || got.AuthorName != "辩手甲" || got.AuthorSeal != "甲" ||
		got.Difficulty != "national" || got.UserStance != "con" ||
		got.OpponentName != "凌厉国辩·压迫型" || got.Outcome != "win" ||
		got.UserTotal == nil || *got.UserTotal != 82.5 || got.AssistantTotal == nil || *got.AssistantTotal != 79 {
		t.Fatalf("公开列表元数据缺失: %+v", got)
	}
	for style, want := range map[string]string{
		"logical": "苏格拉底·诘问型", "data": "数据狂魔·实证型", "empathic": "共情型", "aggressive": "凌厉国辩·压迫型",
	} {
		if got := neonReportOpponentName("", "", style); got != want {
			t.Errorf("ai_style %s 映射为 %q，期望 %q", style, got, want)
		}
	}
	if got := neonReportOpponentName("自定义辩手", "目录辩手", "data"); got != "自定义辩手" {
		t.Fatalf("应优先使用自定义辩手快照: %q", got)
	}
}
