package debate

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

// 用户持反方、正方先发言的 standard_4：用户第 3 轮后 AI 是正方四辩结辩，
// 用户第 4 轮结辩不再调用模型，直接完赛。
func TestConProSpeaksFirstStagesAndFinalUserOnly(t *testing.T) {
	store := newMemoryStore(nil)
	fake := ai.NewFake()
	service := NewService(store, fake, NewGate(nil))

	created, err := service.Create(context.Background(), 1, CreateInput{TopicID: topicID(1), UserStance: "con", AIStyle: "logical"})
	if err != nil {
		t.Fatal(err)
	}
	wantSpeaker := []string{"正方二辩", "正方三辩", "正方四辩"}
	wantStage := []string{"攻辩", "自由辩", "结辩"}
	for round := 1; round <= 3; round++ {
		result, status, err := service.Submit(context.Background(), 1, created.ID, SubmitInput{
			RoundNo: round, Content: "反方第" + string(rune('0'+round)) + "轮发言",
			ClientRequestID: openingFlowUUID(round),
		})
		if err != nil || status != 201 || len(result.Turn.Messages) != 2 {
			t.Fatalf("第 %d 轮应正常生成 AI 回复: status=%d err=%v turn=%+v", round, status, err, result.Turn)
		}
	}
	records := fake.Records()
	if len(records) != 3 {
		t.Fatalf("前三轮应各调用一次模型，实际 %d", len(records))
	}
	var firstSystem string
	for i, record := range records {
		if !record.Request.AISpeaksAfterOpening || record.Request.RoundNo != i+1 {
			t.Fatalf("第 %d 轮请求缺少正方后发标记或轮号错误: %+v", i+1, record.Request)
		}
		last := record.Prompt.Messages[len(record.Prompt.Messages)-1]
		if !strings.Contains(last.Content, wantSpeaker[i]) || !strings.Contains(last.Content, wantStage[i]) {
			t.Fatalf("第 %d 轮 AI 阶段错误，期望 %s/%s，实际:\n%s", i+1, wantSpeaker[i], wantStage[i], last.Content)
		}
		if i == 0 {
			firstSystem = record.Prompt.Messages[0].Content
		} else if record.Prompt.Messages[0].Content != firstSystem {
			t.Fatalf("第 %d 轮 system 与首轮不一致，KV Cache 前缀会被破坏", i+1)
		}
		if strings.Contains(record.Prompt.Messages[0].Content, "本轮环节") {
			t.Fatal("每轮变化的环节不得写入 system")
		}
	}

	result, status, err := service.Submit(context.Background(), 1, created.ID, SubmitInput{
		RoundNo: 4, Content: "反方四辩结辩", ClientRequestID: openingFlowUUID(4),
	})
	if err != nil || status != 201 {
		t.Fatalf("最后一轮应直接完赛: status=%d err=%v", status, err)
	}
	if len(fake.Records()) != 3 {
		t.Fatalf("最后一轮不得再调用模型，实际调用 %d 次", len(fake.Records()))
	}
	if len(result.Turn.Messages) != 1 || result.Turn.Messages[0].Role != "user" {
		t.Fatalf("最后一轮只应保存用户发言: %+v", result.Turn.Messages)
	}
	if result.CompletedRounds != 4 || result.DebateStatus != "completed" {
		t.Fatalf("最后一轮应完成会话: %+v", result)
	}

	detail, err := service.Detail(context.Background(), 1, created.ID)
	if err != nil || detail.Debate.Status != "completed" || detail.Debate.CompletedRounds != 4 {
		t.Fatalf("完赛状态未持久化: %+v %v", detail.Debate, err)
	}
	if len(detail.Turns[3].Messages) != 1 {
		t.Fatalf("第 4 轮不应有 assistant 消息: %+v", detail.Turns[3].Messages)
	}

	// 完赛后总结必须接受最后一轮只有用户消息的形状。
	if _, status, err = service.Summary(context.Background(), 1, created.ID, SummaryInput{}); err != nil || status != 201 {
		t.Fatalf("完赛总结应兼容用户结辩: status=%d err=%v", status, err)
	}
}

func openingFlowUUID(round int) string {
	return "550e8400-e29b-41d4-a716-44665544000" + string(rune('0'+round))
}

type failUserOnlyStore struct {
	*memoryStore
	err error
}

func (s failUserOnlyStore) CompleteUserOnly(context.Context, uint64, Debate, Turn, bool) (Detail, error) {
	return Detail{}, s.err
}

// 最后一轮写回确定失败时，必须把轮次标记为 failed，不能让用户卡在 generating。
func TestConProSpeaksFirstFinalWriteFailureMarksTurnFailed(t *testing.T) {
	store := failUserOnlyStore{memoryStore: newMemoryStore(nil), err: errors.New("db unavailable")}
	service := NewService(store, ai.NewFake(), NewGate(nil))

	created, err := service.Create(context.Background(), 1, CreateInput{TopicID: topicID(1), UserStance: "con", AIStyle: "logical"})
	if err != nil {
		t.Fatal(err)
	}
	for round := 1; round <= 3; round++ {
		if _, status, err := service.Submit(context.Background(), 1, created.ID, SubmitInput{
			RoundNo: round, Content: "反方第" + string(rune('0'+round)) + "轮发言",
			ClientRequestID: openingFlowUUID(round),
		}); err != nil || status != 201 {
			t.Fatalf("第 %d 轮应正常完成: status=%d err=%v", round, status, err)
		}
	}

	_, _, err = service.Submit(context.Background(), 1, created.ID, SubmitInput{
		RoundNo: 4, Content: "反方四辩结辩", ClientRequestID: openingFlowUUID(4),
	})
	var failure *Failure
	if err == nil || !errors.As(err, &failure) || failure.Status != 503 {
		t.Fatalf("写回失败应返回 503: %v", err)
	}
	detail, detailErr := service.Detail(context.Background(), 1, created.ID)
	if detailErr != nil {
		t.Fatal(detailErr)
	}
	if len(detail.Turns) != 4 || detail.Turns[3].Status != "failed" {
		t.Fatalf("失败轮次应标记为 failed 以允许重试: %+v", detail.Turns)
	}
}
