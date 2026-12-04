package debate

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

func TestOpeningStatusFor(t *testing.T) {
	cases := []struct {
		stance string
		pro    bool
		want   string
	}{
		{"con", true, "pending"},
		{"con", false, "not_required"},
		{"pro", true, "not_required"},
		{"pro", false, "not_required"},
	}
	for _, tc := range cases {
		if got := OpeningStatusFor(tc.stance, tc.pro); got != tc.want {
			t.Fatalf("OpeningStatusFor(%q,%v)=%q, want %q", tc.stance, tc.pro, got, tc.want)
		}
	}
}

func TestOpeningRequestDefaultsAndValidation(t *testing.T) {
	in, err := parseCreateRequest(createRequest{TopicID: []byte(`"1"`), UserStance: "con"})
	if err != nil || in.ProSpeaksFirst == nil || !*in.ProSpeaksFirst {
		t.Fatalf("缺省 pro_speaks_first 应为 true: %+v, %v", in, err)
	}
	in, err = parseCreateRequest(createRequest{TopicID: []byte(`"1"`), UserStance: "con", ProSpeaksFirst: []byte(`false`)})
	if err != nil || in.ProSpeaksFirst == nil || *in.ProSpeaksFirst {
		t.Fatalf("显式 false 应被保留: %+v, %v", in, err)
	}
	for _, raw := range []string{`null`, `"true"`, `1`} {
		if _, err := parseCreateRequest(createRequest{TopicID: []byte(`"1"`), UserStance: "con", ProSpeaksFirst: []byte(raw)}); err == nil {
			t.Fatalf("非法 pro_speaks_first 应被拒绝: %s", raw)
		}
	}
}

func TestOpeningPromptUsesProDebaterContext(t *testing.T) {
	prompt, err := ai.BuildPrompt(ai.Request{
		Opening: true, UserStance: ai.StanceCon, Mode: ai.ModeStandard4,
		AIStyle: ai.StyleAggressive, Difficulty: "national", CupStage: "final",
		OpponentPersona: "压迫型辩手，先拆前提再追问",
		Topic:           ai.Topic{Title: "人工智能应否进入课堂", Description: "讨论课堂使用边界"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if prompt.Version != ai.OpeningPromptVersion || len(prompt.Messages) != 2 {
		t.Fatalf("unexpected opening prompt: %+v", prompt)
	}
	system := prompt.Messages[0].Content
	for _, want := range []string{"正方", "开篇立论", "决赛"} {
		if !strings.Contains(system, want) {
			t.Fatalf("opening system missing %q: %s", want, system)
		}
	}
	if !strings.Contains(prompt.Messages[1].Content, "压迫型辩手") {
		t.Fatalf("persona should stay in user data: %s", prompt.Messages[1].Content)
	}
	custom, err := ai.BuildPrompt(ai.Request{
		Opening: true, UserStance: ai.StanceCon, Mode: ai.ModeStandard4, Custom: true,
		Topic: ai.Topic{Title: "私有辩题标题", Description: "私有背景"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(custom.Messages[0].Content, "私有辩题标题") || !strings.Contains(custom.Messages[1].Content, "私有辩题标题") {
		t.Fatal("自定义题开篇立论应把题目原文放在 user 数据段")
	}
}

func TestOpeningContextInjectedIntoPrompts(t *testing.T) {
	opening := "正方一辩开篇立论：我方主张先定标准，再比较长期效果。"
	prompt, err := ai.BuildPrompt(ai.Request{
		UserStance: ai.StanceCon, Mode: ai.ModeStandard4, AIStyle: ai.StyleLogical,
		RoundNo: 2, UserContent: "反方第二轮回应。", OpeningContent: opening,
		CompletedTurns: []ai.CompletedTurn{{RoundNo: 1, UserContent: "反方第一轮。", AssistantContent: "正方第一轮。"}},
		Topic:          ai.Topic{Title: "辩题", Description: "说明"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(prompt.Messages[0].Content, opening) {
		t.Fatal("预设辩题应在 system 注入开篇立论")
	}
	custom, err := ai.BuildPrompt(ai.Request{
		UserStance: ai.StanceCon, Mode: ai.ModeStandard4, AIStyle: ai.StyleLogical,
		RoundNo: 1, UserContent: "反方第一轮。", OpeningContent: opening, Custom: true,
		Topic: ai.Topic{Title: "私有辩题", Description: "私有背景"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(custom.Messages[0].Content, opening) || strings.Contains(custom.Messages[0].Content, "私有辩题") {
		t.Fatal("自定义辩题的开篇立论与题目原文不得进入 system")
	}
	if !strings.Contains(custom.Messages[1].Content, opening) {
		t.Fatal("自定义辩题应在 user 数据段注入开篇立论")
	}

	summary, err := ai.BuildSummaryPrompt(ai.SummaryRequest{
		UserStance: ai.StanceCon, Mode: ai.ModeStandard4, OpeningContent: opening,
		Topic: ai.Topic{Title: "辩题", Description: "说明"},
		Turns: []ai.CompletedTurn{
			{RoundNo: 1, UserContent: "反方一", AssistantContent: "正方一"},
			{RoundNo: 2, UserContent: "反方二", AssistantContent: "正方二"},
			{RoundNo: 3, UserContent: "反方三", AssistantContent: "正方三"},
			{RoundNo: 4, UserContent: "反方四", AssistantContent: "正方四"},
		},
	})
	if err != nil || !strings.Contains(summary.Messages[0].Content, opening) {
		t.Fatalf("总结未注入开篇立论: %v", err)
	}
}

func TestFakeOpeningReplyIsCanonicalChinese(t *testing.T) {
	result, err := ai.NewFake().Generate(context.Background(), ai.Request{
		Opening: true, UserStance: ai.StanceCon, Mode: ai.ModeStandard4,
		Topic: ai.Topic{Title: "人工智能应否进入课堂", Description: "说明"},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"各位评委", "我方认为", "综上", "谢谢"} {
		if !strings.Contains(result.Content, want) {
			t.Fatalf("Fake 开篇立论缺少 %q: %s", want, result.Content)
		}
	}
	if result.Metadata.Model != "fake" || result.Metadata.PromptVersion != ai.OpeningPromptVersion {
		t.Fatalf("unexpected fake metadata: %+v", result.Metadata)
	}
}

func TestOpeningContextReachesTeammateVerdictAndReview(t *testing.T) {
	opening := "正方一辩开篇立论：先定判断标准，再比较长期效果。"
	detail := Detail{Debate: Debate{
		UserStance: "con", Mode: string(ai.ModeStandard4), TopicTitleSnapshot: "辩题",
		OpeningStatus: "completed", OpeningContent: &opening,
	}}
	if got := arenaTeammatePayloadFor(detail, "反方", "回应标准").Opening; got != opening {
		t.Fatalf("teammate payload missing opening: %q", got)
	}
	if got := neonVerdictPromptDataFor(detail, "逻辑").Opening; got != opening {
		t.Fatalf("verdict payload missing opening: %q", got)
	}
	messages := make([]ai.ReviewMessage, 0, 8)
	for round := 1; round <= 4; round++ {
		messages = append(messages,
			ai.ReviewMessage{MessageID: uint64(round*10 + 1), TurnNo: round, Role: ai.RoleUser, Content: "反方发言"},
			ai.ReviewMessage{MessageID: uint64(round*10 + 2), TurnNo: round, Role: ai.RoleAssistant, Content: "正方发言"},
		)
	}
	review, err := ai.BuildReviewPrompt(ai.ReviewRequest{
		UserStance: ai.StanceCon, Mode: ai.ModeStandard4, Topic: ai.Topic{Title: "辩题", Description: "说明"},
		Messages: messages, OpeningContent: opening,
	})
	if err != nil || !strings.Contains(review.Messages[1].Content, opening) {
		t.Fatalf("review transcript missing opening: %v", err)
	}
}

type openingFakeStore struct {
	Store
	detail    Detail
	fresh     bool
	err       error
	completed Debate
	failed    bool
}

func (s *openingFakeStore) ClaimOpening(_ context.Context, _ uint64, _ uint64, admit func() error) (Detail, bool, error) {
	if s.err != nil {
		return Detail{}, false, s.err
	}
	if s.fresh && admit != nil {
		if err := admit(); err != nil {
			return Detail{}, false, err
		}
	}
	return s.detail, s.fresh, nil
}

func (s *openingFakeStore) CompleteOpening(_ context.Context, _ uint64, d Debate, content, model string) (Debate, error) {
	d.OpeningStatus, d.OpeningContent, d.OpeningModelName = "completed", &content, &model
	s.completed = d
	return d, nil
}

func (s *openingFakeStore) FailOpening(context.Context, uint64, Debate) error {
	s.failed = true
	return nil
}

func TestOpeningServiceGeneratesAndReplays(t *testing.T) {
	base := Debate{
		ID: 7, UserStance: "con", Mode: string(ai.ModeStandard4), AIStyle: string(ai.StyleLogical),
		Difficulty: "beginner", TopicTitleSnapshot: "人工智能应否进入课堂", TopicDescriptionSnapshot: "说明",
		ProSpeaksFirst: true, OpeningStatus: "generating", Status: "active",
	}
	store := &openingFakeStore{detail: Detail{Debate: base}, fresh: true}
	service := NewService(store, ai.NewFake(), NewGate(nil))
	dto, status, err := service.opening(context.Background(), 1, 7)
	if err != nil || status != 201 || dto.OpeningStatus != "completed" || dto.OpeningContent == "" {
		t.Fatalf("opening generation failed: %+v %d %v", dto, status, err)
	}
	if store.completed.OpeningModelName == nil || *store.completed.OpeningModelName != "fake" {
		t.Fatalf("opening model not saved: %+v", store.completed)
	}

	replayStore := &openingFakeStore{detail: Detail{Debate: dtoDebate(dto)}, fresh: false}
	replay := NewService(replayStore, ai.NewFake(), NewGate(nil))
	got, status, err := replay.opening(context.Background(), 1, 7)
	if err != nil || status != 200 || got.OpeningStatus != "completed" {
		t.Fatalf("completed opening should replay: %+v %d %v", got, status, err)
	}

	conflict := NewService(&openingFakeStore{err: ErrRoundConflict}, ai.NewFake(), NewGate(nil))
	if _, _, err := conflict.opening(context.Background(), 1, 7); !errors.Is(err, ErrRoundConflict) {
		t.Fatalf("expected round conflict, got %v", err)
	}
}

func dtoDebate(dto DebateDTO) Debate {
	content := dto.OpeningContent
	return Debate{
		ID: 7, UserStance: "con", Mode: string(ai.ModeStandard4), AIStyle: string(ai.StyleLogical),
		Difficulty: "beginner", TopicTitleSnapshot: "人工智能应否进入课堂", TopicDescriptionSnapshot: "说明",
		ProSpeaksFirst: dto.ProSpeaksFirst, OpeningStatus: dto.OpeningStatus, OpeningContent: &content,
	}
}
