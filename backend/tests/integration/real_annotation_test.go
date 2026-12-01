package integration

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
	"github.com/bingqilin456/DebateForge/backend/internal/debate"
	"github.com/google/uuid"
)

// TestRealNeonAnnotations 使用隔离 MySQL 与 Fake 模型验证 V1 四轮批注链路。
// 该测试不调用真实模型，并明确检查 training_v2 不读取 V1 turn_annotations。
func TestRealNeonAnnotations(t *testing.T) {
	f := newDebateFixture(t, ai.NewFake())
	f.service.EnableAnnotations(true)
	debateID := f.create(t)
	texts := []string{
		"我方亮点：先界定批判性思维的判断标准，再说明工具如何提供认知脚手架。",
		"我方漏洞：如果只强调效率，确实可能把流畅表达误认为深度理解，因此需要补充反例。",
		"论据补强：高校课堂可以要求学生提交来源核验与反思记录，让工具使用留下可验证证据。",
		"结辩总结：面对对方杀招，我方承认风险存在，但坚持以审阅、质疑和验证把工具转化为训练。",
	}
	path := "/api/v1/debates/" + debateID
	categories := make(map[string]bool)
	var v1Batches []debate.AnnotationBatchDTO
	for roundNo, content := range texts {
		result := f.request(t, "POST", path+"/turns", map[string]any{
			"round_no": roundNo + 1, "content": content, "client_request_id": uuid.NewString(),
		})
		if result.status != 201 {
			t.Fatalf("round %d status=%d code=%s", roundNo+1, result.status, result.errorCode())
		}
		v1Batches = waitForCompletedAnnotations(t, f, path, roundNo+1)
		if len(v1Batches) != roundNo+1 || v1Batches[roundNo].RoundNo != roundNo+1 {
			t.Fatalf("unexpected V1 batch list: %+v", v1Batches)
		}
		for _, item := range v1Batches[roundNo].Items {
			if !ai.AnnotationCategoryMatchesRole(item.Category, ai.Role(item.Role)) || !item.Anchor.Resolved {
				t.Fatalf("round %d invalid annotation %+v", roundNo+1, item)
			}
			categories[item.Category] = true
		}
	}
	for _, category := range []string{"strength", "fallacy", "evidence", "ai_weakness", "ai_threat"} {
		if !categories[category] {
			t.Fatalf("missing category %s", category)
		}
	}

	trainingID := f.createTraining(t, "pro")
	trainingPath := "/api/v1/debates/" + trainingID
	opening := f.trainingSubmit(t, trainingPath, submitStep("训练赛立论需要说明判断标准和理由。", uuid.NewString()))
	if opening.status != 201 {
		t.Fatalf("training user opening status=%d code=%s", opening.status, opening.errorCode())
	}
	step := f.trainingSubmit(t, trainingPath, askAI(uuid.NewString()))
	if step.status != 201 {
		t.Fatalf("training AI opening status=%d code=%s", step.status, step.errorCode())
	}
	_, training := f.trainingDetail(t, trainingID)
	if len(training.Steps) != 2 || training.Steps[1].Speaker != "assistant" {
		t.Fatalf("expected AI opening step, got %+v", training.Steps)
	}
	trainingStepID := training.Steps[1].ID
	trainingBatches := waitForCompletedAnnotations(t, f, trainingPath, 2)
	if len(trainingBatches) != 1 {
		t.Fatalf("unexpected training batch list: %+v", trainingBatches)
	}
	trainingBatch := trainingBatches[0]
	if trainingBatch.TurnID != trainingStepID || trainingBatch.RoundNo != 2 || len(trainingBatch.Items) == 0 {
		t.Fatalf("training batch does not match committed steps: %+v", trainingBatch)
	}

	// 两套主键可有同一个数值，使用确定不属于目标会话的 ID 验证隔离。
	v1TurnID := v1Batches[0].TurnID
	if v1TurnID == trainingStepID {
		v1TurnID = v1Batches[1].TurnID
	}
	for _, batch := range v1Batches {
		if batch.TurnID == trainingStepID {
			// V1 恰好已有同值 ID 时使用另一个 V1 会话，避免误拒绝合法轮次。
			path = "/api/v1/debates/" + f.create(t)
			break
		}
	}
	for _, retry := range []string{
		path + "/turns/" + trainingStepID + "/annotations/retry",
		trainingPath + "/turns/" + v1TurnID + "/annotations/retry",
	} {
		result := f.request(t, "POST", retry, map[string]any{"expected_attempt_version": 0})
		// 槽释放前会经只读查找并按轮次冲突拒绝。
		if result.status != 404 && result.status != 409 {
			t.Fatalf("cross-mode retry status=%d code=%s", result.status, result.errorCode())
		}
	}

	got := waitForCompletedAnnotations(t, f, "/api/v1/debates/"+debateID, len(v1Batches))
	if !reflect.DeepEqual(got, v1Batches) {
		t.Fatalf("V1 annotation projection changed after training: %+v", got)
	}
}

func waitForCompletedAnnotations(t *testing.T, f *debateFixture, path string, round int) []debate.AnnotationBatchDTO {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for {
		result := f.request(t, "GET", path+"/annotations", nil)
		if result.status != 200 {
			t.Fatalf("annotations status=%d code=%s", result.status, result.errorCode())
		}
		var batches []debate.AnnotationBatchDTO
		if err := json.Unmarshal(result.data()["items"], &batches); err != nil {
			t.Fatal(err)
		}
		for _, batch := range batches {
			if batch.RoundNo == round {
				if batch.Status == "failed" {
					t.Fatalf("annotation batch failed: %+v", batch)
				}
				if batch.Status == "completed" {
					return batches
				}
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("annotation batches incomplete: %+v", batches)
		}
		time.Sleep(100 * time.Millisecond)
	}
}
