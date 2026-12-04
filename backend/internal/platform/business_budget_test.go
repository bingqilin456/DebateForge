package platform

import (
	"net/http"
	"testing"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

// 所有会在请求内等待真实模型的入口都必须拿到完整生成预算；
// 5 秒普通预算只用于读接口与纯数据库写入。
func TestRequestBudgetCoversEveryRealModelRoute(t *testing.T) {
	routes := []string{
		"/api/v1/debates/:id/turns",
		"/api/v1/debates/:id/turns/stream",
		"/api/v1/debates/:id/turns/:turn_id/retry",
		"/api/v1/debates/:id/opening",
		"/api/v1/debates/:id/summary",
		"/api/v1/debates/:id/strategy",
		"/api/v1/debates/:id/turns/:turn_id/annotations/retry",
		"/api/v1/debates/:id/review",
		"/api/v1/debates/:id/issue-cards/analyze",
		"/api/v1/debates/:id/steps",
		"/api/v1/debates/:id/steps/stream",
		"/api/v1/debates/:id/steps/:step_no/retry",
		"/api/v1/dojo/history-quiz",
		"/api/v1/dojo/techniques",
		"/api/v1/debates/:id/arena",
		"/api/v1/debates/:id/verdict",
		"/api/v1/debates/:id/verdict/seats/:seat/retry",
		"/api/v1/debates/:id/repractice",
		"/api/v1/settings/model/test",
		"/api/v1/judges/models/:id/test",
	}
	for _, route := range routes {
		if got := requestBudgetFor(http.MethodPost, route); got != ai.DefaultRequestBudget {
			t.Fatalf("%s 预算 = %v，期望 %v", route, got, ai.DefaultRequestBudget)
		}
	}
	if got := requestBudgetFor(http.MethodGet, "/api/v1/debates/:id/arena"); got != ai.DefaultRequestBudget {
		t.Fatalf("GET /api/v1/debates/:id/arena 预算 = %v，期望 %v", got, ai.DefaultRequestBudget)
	}
}

func TestRequestBudgetKeepsOrdinaryRoutesShort(t *testing.T) {
	cases := []struct {
		method, path string
	}{
		{http.MethodGet, "/api/v1/debates/:id"},
		{http.MethodPost, "/api/v1/debates"},
		{http.MethodPost, "/api/v1/debates/:id/sharing"},
		{http.MethodPost, "/api/v1/profile"},
		{http.MethodPost, "/api/v1/settings/model"},
	}
	for _, tc := range cases {
		if got := requestBudgetFor(tc.method, tc.path); got != OrdinaryRequestBudget {
			t.Fatalf("%s %s 预算 = %v，期望 %v", tc.method, tc.path, got, OrdinaryRequestBudget)
		}
	}
}
