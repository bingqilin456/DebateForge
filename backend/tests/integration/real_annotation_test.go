package integration

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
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
	for roundNo, content := range texts {
		result := f.request(t, "POST", "/api/v1/debates/"+debateID+"/turns", map[string]any{
			"round_no":         roundNo + 1,
			"content":          content,
			"client_request_id": uuid.NewString(),
		})
		if result.status != 201 {
			t.Fatalf("round %d status=%d code=%s", roundNo+1, result.status, result.errorCode())
		}
	}

	var list struct {
		Items []struct {
			RoundNo int    `json:"round_no"`
			Status  string `json:"status"`
			Items   []struct {
				Category string `json:"category"`
			} `json:"items"`
		} `json:"items"`
	}
	deadline := time.Now().Add(30 * time.Second)
	for {
		result := f.request(t, "GET", "/api/v1/debates/"+debateID+"/annotations", nil)
		if result.status != 200 {
			t.Fatalf("annotations status=%d code=%s", result.status, result.errorCode())
		}
		if err := json.Unmarshal(result.data()["items"], &list.Items); err != nil {
			t.Fatal(err)
		}
		completed := 0
		categories := map[string]bool{}
		rounds := map[int]bool{}
		for _, batch := range list.Items {
			if batch.RoundNo < 1 || batch.RoundNo > 4 {
				t.Fatalf("unexpected annotation round %d", batch.RoundNo)
			}
			if batch.Status == "completed" {
				completed++
				rounds[batch.RoundNo] = true
				for _, item := range batch.Items {
					categories[item.Category] = true
				}
			}
		}
		if completed == 4 {
			for _, category := range []string{"strength", "fallacy", "evidence", "ai_weakness", "ai_threat"} {
				if !categories[category] {
					t.Fatalf("missing category %s", category)
				}
			}
			for round := 1; round <= 4; round++ {
				if !rounds[round] {
					t.Fatalf("missing completed annotation batch for round %d", round)
				}
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("annotation batches incomplete: %+v", list.Items)
		}
		time.Sleep(100 * time.Millisecond)
	}

	training := f.request(t, "POST", "/api/v1/training-debates", map[string]any{
		"topic_id":    "1",
		"user_stance": "pro",
		"ai_style":    "logical",
	})
	if training.status != 201 {
		t.Fatalf("training create status=%d code=%s", training.status, training.errorCode())
	}
	var trainingID string
	if err := json.Unmarshal(training.data()["id"], &trainingID); err != nil {
		t.Fatal(err)
	}
	trainingAnnotations := f.request(t, "GET", "/api/v1/debates/"+trainingID+"/annotations", nil)
	if trainingAnnotations.status != 200 {
		t.Fatalf("training annotations status=%d code=%s", trainingAnnotations.status, trainingAnnotations.errorCode())
	}
	var empty struct {
		Items []any `json:"items"`
	}
	if err := json.Unmarshal(trainingAnnotations.data()["items"], &empty.Items); err != nil {
		t.Fatal(err)
	}
	if len(empty.Items) != 0 {
		t.Fatalf("training_v2 unexpectedly received V1 annotations: %s", trainingAnnotations.data()["items"])
	}
}
