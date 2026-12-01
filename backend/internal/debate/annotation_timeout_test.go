package debate

import (
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

// 真实个人模型的批注必须拿到完整单次调用预算；10 秒只属于 Fake/本地演示，
// 否则带代码围栏或长历史的中文批注会被误判超时。
func TestAnnotationTimeoutUsesModelBudgetForPersonalModel(t *testing.T) {
	local := &Service{generator: ai.NewFake()}
	if got := local.annotationTimeout(); got != AnnotationAnalysisTimeout {
		t.Fatalf("Fake 批注期限 = %v，期望 %v", got, AnnotationAnalysisTimeout)
	}

	personal := &Service{generator: &PersonalModel{}}
	if got := personal.annotationTimeout(); got != ai.DefaultModelTimeout {
		t.Fatalf("个人模型批注期限 = %v，期望 %v", got, ai.DefaultModelTimeout)
	}
	if ai.DefaultModelTimeout <= AnnotationAnalysisTimeout {
		t.Fatalf("真实模型预算必须长于本地分析期限")
	}
	if ai.DefaultModelTimeout <= 10*time.Second {
		t.Fatalf("真实模型预算过短：%v", ai.DefaultModelTimeout)
	}
}
