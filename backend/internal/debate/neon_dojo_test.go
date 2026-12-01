package debate

import (
	"strings"
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

func TestNeonDojoQuestionIdentityAndAnswer(t *testing.T) {
	seen := map[string]bool{}
	for _, question := range builtinDojoQuestions {
		if seen[question.ID] || question.Correct < 0 || question.Correct >= len(question.Options) ||
			strings.TrimSpace(question.Explanation) == "" {
			t.Fatalf("内置题无效: %s", question.ID)
		}
		seen[question.ID] = true
	}
	evidence := dojoEvidence{Quote: "结论需要更多证据。", Category: ai.AnnotationInsufficientSupport, Reason: "论据不足", Improvement: "加可核对的例子", TopicTitle: "AI 与教育", RoundNo: 2}
	item := dojoHistoryKey(evidence)
	if item.Quote != evidence.Quote || item.Options[item.Correct] != "补充可核对的证据" ||
		!strings.Contains(item.Explanation, evidence.Reason) || item.TopicTitle != evidence.TopicTitle || item.RoundNo != evidence.RoundNo {
		t.Fatalf("历史题未保留可核对的原句或既有批注: %+v", item)
	}
	evidence.Reason = "修改过评语"
	retry := dojoHistoryKey(evidence)
	if item.ID != retry.ID || item.Correct != retry.Correct {
		t.Fatalf("批注修改后题目身份不稳定: %+v", retry)
	}
}

func TestNeonDojoRejectsInvalidPersonalization(t *testing.T) {
	for _, raw := range []string{
		`{"title":" ", "guide":"填入证据"}`,
		`{"title":"论据", "guide":"填入证据", "quote":"编造的原话"}`,
		`题目无法解析`,
	} {
		if _, ok := parseDojoModelOutput(raw); ok {
			t.Fatalf("接受无效个性化内容: %s", raw)
		}
	}
	if _, ok := parseDojoModelOutput(`{"title":"论据", "guide":"填入证据"}`); !ok {
		t.Fatal("有效个性化内容未通过")
	}
	if _, ok := parseDojoModelOutput("```json\n{\"title\":\"论据\", \"guide\":\"填入证据\"}\n```\n以上是本题提示。"); !ok {
		t.Fatal("带代码围栏的个性化内容未通过")
	}
}

func TestNeonDojoQuizOutputValidation(t *testing.T) {
	valid := `{"prompt":"这句话最需要补强哪一处？","options":["补充可核对证据","界定核心概念","回应对方前提","改用权威压服"],"correct_index":0,"explanation":"原句只有结论，没有给出可核对的数据或案例。"}`
	if out, ok := parseDojoQuizOutput("```json\n" + valid + "\n```"); !ok || out.CorrectIndex != 0 || len(out.Options) != 4 {
		t.Fatalf("有效真实出题未通过: %+v", out)
	}
	for _, raw := range []string{
		`{"prompt":"题干","options":["A","B","C"],"correct_index":0,"explanation":"解析"}`,
		`{"prompt":"题干","options":["A","B","C","C"],"correct_index":0,"explanation":"解析"}`,
		`{"prompt":"题干","options":["A","B","C","D"],"correct_index":4,"explanation":"解析"}`,
		`{"prompt":"题干","options":["A","B","C"," "],"correct_index":0,"explanation":"解析"}`,
		`{"prompt":"题干","options":["A","B","C","D"],"correct_index":0,"explanation":"解析","quote":"编造的原话"}`,
	} {
		if _, ok := parseDojoQuizOutput(raw); ok {
			t.Fatalf("接受无效真实出题: %s", raw)
		}
	}
}

func TestNeonDojoHistoryExcludeCyclesOnlyWhenAllSeen(t *testing.T) {
	first := dojoEvidence{Quote: "第一句原话", Category: ai.AnnotationFallacy, Reason: "理由", Improvement: "改进"}
	second := dojoEvidence{Quote: "第二句原话", Category: ai.AnnotationEvidence, Reason: "理由", Improvement: "改进"}
	evidence := []dojoEvidence{first, second}
	candidates, cycled := dojoHistoryCandidates(evidence, []string{dojoHistoryKey(first).ID})
	if cycled || len(candidates) != 1 || candidates[0].Quote != second.Quote {
		t.Fatalf("未优先切到未看过的真题: %+v cycled=%v", candidates, cycled)
	}
	candidates, cycled = dojoHistoryCandidates(evidence, []string{dojoHistoryKey(first).ID, dojoHistoryKey(second).ID})
	if !cycled || len(candidates) != len(evidence) {
		t.Fatalf("全部看过时未允许循环: %+v cycled=%v", candidates, cycled)
	}
}

func TestDojoFirstAttemptOnlyRewardsOnce(t *testing.T) {
	key := builtinDojoQuestions[0]
	correct, wrong := key.Correct, (key.Correct+1)%4
	row := dojoAttempt{}
	if !dojoRewardEligible(row, key, correct) {
		t.Fatal("首次答对应可奖励")
	}
	row.LastChoice = &wrong
	if dojoRewardEligible(row, key, correct) {
		t.Fatal("首答错后重答对不得奖励")
	}
	row.LastChoice = nil
	row.RewardedAt = new(time.Time)
	if dojoRewardEligible(row, key, correct) {
		t.Fatal("已奖励题目不得重复奖励")
	}
}

func TestDojoRecordsExcludeUnansweredAndKeepAnsweredState(t *testing.T) {
	key := builtinDojoQuestions[0]
	wrong := (key.Correct + 1) % 4
	row := dojoAttempt{QuestionID: key.ID, LastChoice: &wrong}
	record := dojoRecordFor(key, row)
	if record.Rewarded || record.CorrectOnce || record.Feedback.FirstAttempt || record.Question.ID != key.ID {
		t.Fatalf("错答记录状态不符: %+v", record)
	}
	now := time.Now()
	row.LastChoice = &key.Correct
	row.RewardedAt = &now
	record = dojoRecordFor(key, row)
	if !record.Rewarded || !record.CorrectOnce || record.AnsweredAt == nil {
		t.Fatalf("首答对记录状态不符: %+v", record)
	}
}

func TestDojoLegacyOptionsDetection(t *testing.T) {
	legacy := dojoHistoryKey(dojoEvidence{Quote: "旧题", Category: ai.AnnotationFallacy, Reason: "理由", Improvement: "改进"})
	if !dojoUsesLegacyOptions(legacy) {
		t.Fatal("旧版通用选项应被识别")
	}
	legacy.Options[0], legacy.Options[1] = legacy.Options[1], legacy.Options[0]
	if !dojoUsesLegacyOptions(legacy) {
		t.Fatal("旧版选项轮转后仍应被识别")
	}
	specific := legacy
	specific.Options = [4]string{"稻草人谬误", "循环论证", "诉诸权威", "幸存者偏差"}
	if dojoUsesLegacyOptions(specific) {
		t.Fatal("具体逻辑谬误选项不应被误判为旧版")
	}
}
