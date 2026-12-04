package platform

import (
	"context"
	"errors"
	"github.com/bingqilin456/DebateForge/backend/internal/ai"
	"github.com/bingqilin456/DebateForge/backend/internal/auth"
	"github.com/bingqilin456/DebateForge/backend/internal/debate"
	"github.com/bingqilin456/DebateForge/backend/internal/topic"
	"github.com/gin-gonic/gin"
	"log/slog"
	"net/http"
	"time"
)

// HTTPWriteTimeout 为 socket 提供兜底；路由入口使用更短的实际请求期限。
const HTTPWriteTimeout = 65 * time.Second
const OrdinaryRequestBudget = 5 * time.Second

// longBudgetRoutes 是会产生真实模型调用（或等待供应商连通性）的精确 POST 路由。
// 这些入口必须拿到完整生成预算，否则 BYOK 真实模型会被 5 秒普通预算提前取消，
// 表现为 504 model_timeout 或客户端连接被关闭。
var longBudgetRoutes = map[string]struct{}{
	"/api/v1/debates/:id/turns":                            {},
	"/api/v1/debates/:id/turns/stream":                     {},
	"/api/v1/debates/:id/turns/:turn_id/retry":             {},
	"/api/v1/debates/:id/opening":                          {},
	"/api/v1/debates/:id/summary":                          {},
	"/api/v1/debates/:id/strategy":                         {},
	"/api/v1/debates/:id/turns/:turn_id/annotations/retry": {},
	"/api/v1/debates/:id/review":                           {},
	"/api/v1/debates/:id/issue-cards/analyze":              {},
	"/api/v1/debates/:id/steps":                            {},
	"/api/v1/debates/:id/steps/stream":                     {},
	"/api/v1/debates/:id/steps/:step_no/retry":             {},
	"/api/v1/dojo/history-quiz":                            {},
	"/api/v1/dojo/techniques":                              {},
	// 竞技场辅助、三席裁决与修订重评都会在请求内等待用户自己的真实模型。
	"/api/v1/debates/:id/arena":                     {},
	"/api/v1/debates/:id/verdict":                   {},
	"/api/v1/debates/:id/verdict/seats/:seat/retry": {},
	"/api/v1/debates/:id/repractice":                {},
	// 连接测试会访问供应商 /models；与生成入口共用同一预算，避免误判不可用。
	"/api/v1/settings/model/test":    {},
	"/api/v1/judges/models/:id/test": {},
}

// requestBudgetFor 只按方法与 Gin 已匹配的精确路由选择预算，客户端无法用伪造后缀取得长预算。
func requestBudgetFor(method, fullPath string) time.Duration {
	if method == http.MethodPost {
		if _, ok := longBudgetRoutes[fullPath]; ok {
			return ai.DefaultRequestBudget
		}
	}
	// GET /arena 会在首次读取新完成轮次时按需调用 BYOK 模型提炼交锋焦点并持久化，需要完整生成预算。
	if method == http.MethodGet && fullPath == "/api/v1/debates/:id/arena" {
		return ai.DefaultRequestBudget
	}
	return OrdinaryRequestBudget
}

func NewBusinessRouter(logger *slog.Logger, db DatabasePinger, a *auth.Handler, t *topic.Handler, d *debate.Handler, extra ...func(*gin.RouterGroup, *auth.Handler)) *gin.Engine {
	router := NewRouter(logger, db, a)
	group := router.Group("/api/v1")
	if t != nil {
		t.RegisterRoutes(group, a)
	}
	if d != nil {
		d.RegisterRoutes(group, a)
	}
	for _, register := range extra {
		register(group, a)
	}
	return router
}

// requestBudget 必须早于认证和请求体读取。Gin 已匹配路由，客户端不能用伪造后缀取得长预算。
func requestBudget(logger *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		budget := requestBudgetFor(c.Request.Method, c.FullPath())
		ctx, cancel := context.WithTimeout(c.Request.Context(), budget)
		defer cancel()
		c.Request = c.Request.WithContext(ctx)
		deadline, _ := ctx.Deadline()
		e := http.NewResponseController(c.Writer).SetWriteDeadline(deadline)
		// Recorder 不支持 socket 期限；真实 net/http writer 支持，不忽略其他失败。
		if e != nil && !errors.Is(e, http.ErrNotSupported) {
			logger.Error("HTTP 写期限设置失败", "error_code", "internal_error")
			writeError(c, 500, "internal_error", "服务暂时不可用")
			return
		}
		c.Next()
	}
}
