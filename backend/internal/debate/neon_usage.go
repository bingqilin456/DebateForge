package debate

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
	"github.com/bingqilin456/DebateForge/backend/internal/auth"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// 本文件集中承载三类“用量与个人中心”能力：
//  1. neon_usage_logs 的真实模型 Token/花费记账（异步、失败只记脱敏 warn）；
//  2. DeepSeek API Key 余额查询代理（服务端发起、60 秒内存缓存）；
//  3. 个人中心/公开主页思辨热力图与成就聚合（Asia/Shanghai 自然日）。
// 记账只记录真实供应商调用，Fake/Demo 不产生账本行；任何记账失败都不得阻断主业务。

const (
	neonSceneDebate      = "debate"
	neonSceneAnnotation  = "annotation"
	neonSceneVerdict     = "verdict"
	neonSceneSummary     = "summary"
	neonSceneArenaAssist = "arena_assist"
	neonSceneDojo        = "dojo"
	neonSceneRepractice  = "repractice"
)

var neonUsageSceneLabels = map[string]string{
	neonSceneDebate:      "对辩交锋",
	neonSceneAnnotation:  "行内批注",
	neonSceneVerdict:     "裁判团打分",
	neonSceneSummary:     "复盘总结",
	neonSceneArenaAssist: "队友与锦囊",
	neonSceneDojo:        "思辨道场",
	neonSceneRepractice:  "修订重评",
}

// neonUsageSceneOrder 固定分场景账本的返回顺序，避免前端因查询顺序漂移。
var neonUsageSceneOrder = []string{
	neonSceneDebate, neonSceneAnnotation, neonSceneVerdict, neonSceneSummary,
	neonSceneArenaAssist, neonSceneDojo, neonSceneRepractice,
}

func neonUsageSceneValid(scene string) bool {
	_, ok := neonUsageSceneLabels[scene]
	return ok
}

func neonUsageSceneLabel(scene string) string {
	if label, ok := neonUsageSceneLabels[scene]; ok {
		return label
	}
	return scene
}

// neonUsageLog 是一行真实模型调用的账本记录。表结构见 00033 前向迁移。
type neonUsageLog struct {
	UserID           uint64
	Provider         string
	Model            string
	Scene            string
	InputTokens      int
	OutputTokens     int
	EstimatedCostCNY float64
	CreatedAt        time.Time
}

func (neonUsageLog) TableName() string { return "neon_usage_logs" }

// neonUsagePrice 是公开牌价的保守参考值（人民币 / 百万 token）。
// 各服务商可能在未通知的情况下调价，账本只用于“估算花费”，不作为账单依据。
type neonUsagePrice struct {
	inputCNYPerMillion    float64
	cacheHitCNYPerMillion float64
	outputCNYPerMillion   float64
}

func neonUsagePriceFor(provider, model string) neonUsagePrice {
	provider = strings.ToLower(strings.TrimSpace(provider))
	model = strings.ToLower(strings.TrimSpace(model))
	switch provider {
	case "deepseek":
		// DeepSeek 现行标准：缓存命中输入 ¥0.2/M，未命中输入 ¥2/M，输出 ¥3/M；
		// reasoner 命中 ¥0.2/M、未命中 ¥4/M、输出 ¥16/M。
		if strings.Contains(model, "reasoner") || strings.Contains(model, "r1") {
			return neonUsagePrice{4, 0.2, 16}
		}
		return neonUsagePrice{2, 0.2, 3}
	case "openai":
		// 常见旗舰模型公开价约 $2.5/$10 每百万 token，按保守汇率折算。
		// 未单独建模缓存折扣时按未命中输入价保守估算。
		return neonUsagePrice{18, 18, 72}
	case "doubao":
		return neonUsagePrice{2, 2, 8}
	default:
		// custom 与未知服务商使用保守默认价，宁可高估也不低估用户支出。
		return neonUsagePrice{10, 10, 30}
	}
}

// neonUsageCostCNY 按未命中/命中输入与输出 token 分别计费，
// 并四舍五入到 DECIMAL(10,6) 精度。缓存命中数不得超过输入总数。
func neonUsageCostCNY(provider, model string, inputTokens, cacheHitTokens, outputTokens int) float64 {
	if inputTokens < 0 {
		inputTokens = 0
	}
	if cacheHitTokens < 0 {
		cacheHitTokens = 0
	}
	if cacheHitTokens > inputTokens {
		cacheHitTokens = inputTokens
	}
	if outputTokens < 0 {
		outputTokens = 0
	}
	price := neonUsagePriceFor(provider, model)
	missTokens := inputTokens - cacheHitTokens
	cost := float64(missTokens)/1_000_000*price.inputCNYPerMillion +
		float64(cacheHitTokens)/1_000_000*price.cacheHitCNYPerMillion +
		float64(outputTokens)/1_000_000*price.outputCNYPerMillion
	if cost <= 0 {
		return 0
	}
	return math.Round(cost*1_000_000) / 1_000_000
}

func neonUsageKnownTokens(count ai.TokenCount) int {
	if !count.Known || count.Value < 0 {
		return 0
	}
	return count.Value
}

func neonUsageRecordable(usage ai.Usage) bool {
	return usage.PromptTokens.Known || usage.CompletionTokens.Known || usage.TotalTokens.Known
}

// neonUsageForCall 选择一次真实调用最终应记账的用量：
// 受控错误里若保留了供应商用量则优先使用，否则回退到调用方收到的部分结果。
func neonUsageForCall(usage ai.Usage, callErr error) (ai.Usage, bool) {
	if callErr == nil {
		return usage, true
	}
	var controlled *ai.Error
	if !errors.As(callErr, &controlled) {
		return ai.Usage{}, false
	}
	if neonUsageRecordable(controlled.Usage) {
		return controlled.Usage, true
	}
	if neonUsageRecordable(usage) {
		return usage, true
	}
	return ai.Usage{}, false
}

// newNeonUsageLog 把一次调用的用量快照编码为账本行；单项未知按 0 记账。
// 供应商只返回 total_tokens 时，将总量保守记入输入侧，避免整行丢失。
func newNeonUsageLog(userID uint64, scene, provider, model string, usage ai.Usage, now time.Time) neonUsageLog {
	inputTokens := neonUsageKnownTokens(usage.PromptTokens)
	cacheHitTokens := neonUsageKnownTokens(usage.PromptCacheHitTokens)
	outputTokens := neonUsageKnownTokens(usage.CompletionTokens)
	// 少数供应商只返回 total_tokens。保守地把总量记入输入侧，避免
	// 账本把真实调用记录成全 0，同时不伪造 completion token。
	if inputTokens == 0 && outputTokens == 0 && usage.TotalTokens.Known && usage.TotalTokens.Value > 0 {
		inputTokens = usage.TotalTokens.Value
	}
	return neonUsageLog{
		UserID: userID, Provider: provider, Model: model, Scene: scene,
		InputTokens: inputTokens, OutputTokens: outputTokens,
		EstimatedCostCNY: neonUsageCostCNY(provider, model, inputTokens, cacheHitTokens, outputTokens),
		CreatedAt:        now.UTC(),
	}
}

// recordUsage 异步落账：使用脱离请求取消的短上下文，失败只写脱敏 warn。
// 任何 panic 或数据库错误都被吞掉，绝不回传主业务。
func (p *PersonalModel) recordUsage(ctx context.Context, userID uint64, scene, provider, model string, usage ai.Usage, callErr error) {
	if p == nil || p.db == nil || userID == 0 || !neonUsageSceneValid(scene) {
		return
	}
	usage, ok := neonUsageForCall(usage, callErr)
	if !ok {
		return
	}
	entry := newNeonUsageLog(userID, scene, provider, model, usage, time.Now())
	saveCtx := context.Background()
	if ctx != nil {
		// 记账户外于请求生命周期：客户端断开也要把已产生的费用记下来。
		saveCtx = context.WithoutCancel(ctx)
	}
	go func() {
		defer func() {
			if recover() != nil {
				slog.Warn("模型用量记账失败", "scene", scene, "error_code", "usage_log_panic")
			}
		}()
		writeCtx, cancel := context.WithTimeout(saveCtx, 3*time.Second)
		defer cancel()
		if err := p.db.WithContext(writeCtx).Create(&entry).Error; err != nil {
			// 只记录受控错误类目，不写 SQL、模型 Key、题面或发言。
			slog.Warn("模型用量记账失败", "scene", scene, "provider", provider, "error_code", "usage_log_failed")
		}
	}()
}

// ---- DeepSeek 余额查询 ----

const (
	neonBalanceTimeout      = 4500 * time.Millisecond
	neonBalanceCacheTTL     = 60 * time.Second
	neonDeepSeekConsoleURL  = "https://platform.deepseek.com/usage"
	neonOpenAIConsoleURL    = "https://platform.openai.com/usage"
	neonDoubaoConsoleURL    = "https://console.volcengine.com/ark"
	neonBalanceUnknownMsg   = "该服务商暂不支持用 API Key 直查余额，可查看本地用量账本或前往官方控制台核对。"
	neonBalanceFailedMsg    = "暂时无法获取 DeepSeek 余额，请稍后重试，或前往官方控制台核对。"
	neonBalanceNoModelMsg   = "尚未配置个人模型，配置后可在本地用量账本查看消耗。"
	neonBalanceBrokenMsg    = "个人模型配置暂时不可用，请稍后再试。"
	neonBalanceInvalidMsg   = "未能读取 DeepSeek 余额，请稍后重试或前往官方控制台核对。"
	neonBalanceCNYCurrency  = "CNY"
	neonBalanceResponseSize = 16 << 10
)

// neonModelBalance 是 GET /api/v1/settings/model/balance 的响应体。
// 所有字段都由服务端受控生成：不包含 API Key，也不包含供应商原始错误正文。
type neonModelBalance struct {
	Supported       bool   `json:"supported"`
	Provider        string `json:"provider"`
	Configured      bool   `json:"configured"`
	Currency        string `json:"currency"`
	TotalBalance    string `json:"total_balance"`
	GrantedBalance  string `json:"granted_balance"`
	ToppedUpBalance string `json:"topped_up_balance"`
	IsAvailable     bool   `json:"is_available"`
	CheckedAt       string `json:"checked_at"`
	Cached          bool   `json:"cached"`
	ConsoleURL      string `json:"console_url"`
	Message         string `json:"message"`
	ErrorCode       string `json:"error_code,omitempty"`
}

type neonBalanceCacheEntry struct {
	value    neonModelBalance
	storedAt time.Time
}

// neonBalanceCache 是进程内按 user_id 的 60 秒缓存。
type neonBalanceCache struct {
	mu      sync.Mutex
	entries map[uint64]neonBalanceCacheEntry
}

func (c *neonBalanceCache) load(userID uint64, at time.Time) (neonModelBalance, bool) {
	if c == nil || userID == 0 {
		return neonModelBalance{}, false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[userID]
	if !ok {
		return neonModelBalance{}, false
	}
	if at.Sub(entry.storedAt) >= neonBalanceCacheTTL || at.Before(entry.storedAt) {
		delete(c.entries, userID)
		return neonModelBalance{}, false
	}
	return entry.value, true
}

func (c *neonBalanceCache) store(userID uint64, at time.Time, value neonModelBalance) {
	if c == nil || userID == 0 {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.entries == nil {
		c.entries = make(map[uint64]neonBalanceCacheEntry)
	}
	for id, entry := range c.entries {
		if at.Sub(entry.storedAt) >= neonBalanceCacheTTL || at.Before(entry.storedAt) {
			delete(c.entries, id)
		}
	}
	c.entries[userID] = neonBalanceCacheEntry{value: value, storedAt: at}
}

// neonBalanceFailure 是余额查询的受控内部错误，Code 之外不携带任何原文。
type neonBalanceFailure struct{ code string }

func (e *neonBalanceFailure) Error() string { return e.code }

func neonBalanceErrorCode(err error) string {
	var failure *neonBalanceFailure
	if errors.As(err, &failure) && failure.code != "" {
		return failure.code
	}
	return "balance_unavailable"
}

func neonProviderConsoleURL(provider string) string {
	switch provider {
	case "deepseek":
		return neonDeepSeekConsoleURL
	case "openai":
		return neonOpenAIConsoleURL
	case "doubao":
		return neonDoubaoConsoleURL
	default:
		return ""
	}
}

// neonBalanceForProvider 生成“服务商级”的受控余额视图。
// 只有 deepseek 支持用 API Key 直查；其余服务商返回 supported=false 与官方控制台。
func neonBalanceForProvider(out neonModelBalance, provider string) neonModelBalance {
	out.Provider = provider
	out.Configured = provider != ""
	out.ConsoleURL = neonProviderConsoleURL(provider)
	if provider != "deepseek" {
		out.Supported = false
		out.Message = neonBalanceUnknownMsg
	}
	return out
}

// deepSeekBalanceEndpoint 从配置的 base_url 解析余额接口；
// 完整 URL 以 /user/balance 结尾时直接使用，便于单测注入本地测试地址。
func deepSeekBalanceEndpoint(baseURL string) string {
	base := strings.TrimSpace(baseURL)
	if base == "" {
		base = personalModelBaseURL
	}
	base = strings.TrimRight(base, "/")
	if strings.HasSuffix(base, "/user/balance") {
		return base
	}
	if strings.HasSuffix(base, "/v1") {
		base = strings.TrimSuffix(base, "/v1")
	}
	return base + "/user/balance"
}

type deepSeekBalanceInfo struct {
	Currency        string `json:"currency"`
	TotalBalance    string `json:"total_balance"`
	GrantedBalance  string `json:"granted_balance"`
	ToppedUpBalance string `json:"topped_up_balance"`
}

type deepSeekBalanceResponse struct {
	IsAvailable  bool                  `json:"is_available"`
	BalanceInfos []deepSeekBalanceInfo `json:"balance_infos"`
}

// neonDeepSeekBalance 是已复核的余额快照，金额统一格式化为两位小数。
type neonDeepSeekBalance struct {
	Currency        string
	TotalBalance    string
	GrantedBalance  string
	ToppedUpBalance string
	IsAvailable     bool
}

// neonBalanceAmount 只接受有限非负金额并格式化为两位小数，拒绝任何超长或异常原文。
func neonBalanceAmount(raw string) (string, bool) {
	value := strings.TrimSpace(raw)
	if value == "" || len(value) > 32 {
		return "", false
	}
	amount, err := strconv.ParseFloat(value, 64)
	if err != nil || math.IsNaN(amount) || math.IsInf(amount, 0) || amount < 0 || amount > 1_000_000_000 {
		return "", false
	}
	return strconv.FormatFloat(amount, 'f', 2, 64), true
}

// parseDeepSeekBalance 解析 /user/balance 响应，优先取 CNY 余额项。
func parseDeepSeekBalance(body []byte) (neonDeepSeekBalance, error) {
	var payload deepSeekBalanceResponse
	if err := json.Unmarshal(body, &payload); err != nil || len(payload.BalanceInfos) == 0 {
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_invalid_response"}
	}
	info := payload.BalanceInfos[0]
	for _, candidate := range payload.BalanceInfos {
		if strings.EqualFold(strings.TrimSpace(candidate.Currency), neonBalanceCNYCurrency) {
			info = candidate
			break
		}
	}
	currency := strings.ToUpper(strings.TrimSpace(info.Currency))
	if currency == "" {
		currency = neonBalanceCNYCurrency
	}
	total, ok := neonBalanceAmount(info.TotalBalance)
	if !ok {
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_invalid_response"}
	}
	granted, ok := neonBalanceAmount(info.GrantedBalance)
	if !ok {
		granted = "0.00"
	}
	toppedUp, ok := neonBalanceAmount(info.ToppedUpBalance)
	if !ok {
		toppedUp = "0.00"
	}
	return neonDeepSeekBalance{Currency: currency, TotalBalance: total, GrantedBalance: granted, ToppedUpBalance: toppedUp, IsAvailable: payload.IsAvailable}, nil
}

// fetchDeepSeekBalance 使用当前用户解密后的 Key 在服务端请求余额。
// 网络、认证、解析错误都折叠为受控错误码，绝不把供应商原文写入错误或日志。
func (p *PersonalModel) fetchDeepSeekBalance(ctx context.Context, baseURL, key string) (neonDeepSeekBalance, error) {
	if p == nil || p.client == nil {
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_unavailable"}
	}
	requestCtx, cancel := context.WithTimeout(ctx, neonBalanceTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(requestCtx, http.MethodGet, deepSeekBalanceEndpoint(baseURL), nil)
	if err != nil {
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_unavailable"}
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Accept", "application/json")
	res, err := p.client.Do(req)
	if err != nil {
		var timeout net.Error
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &timeout) && timeout.Timeout()) {
			return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_timeout"}
		}
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_unavailable"}
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusForbidden:
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_auth_failed"}
	default:
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_unavailable"}
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, neonBalanceResponseSize))
	if err != nil {
		return neonDeepSeekBalance{}, &neonBalanceFailure{"balance_unavailable"}
	}
	return parseDeepSeekBalance(body)
}

// modelBalance 返回受控余额视图；任何失败同样以 200 响应体表达，不抛业务错误。
func (p *PersonalModel) modelBalance(ctx context.Context, userID uint64, refresh bool) neonModelBalance {
	return p.modelBalanceAt(ctx, userID, refresh, time.Now().UTC())
}

func (p *PersonalModel) modelBalanceAt(ctx context.Context, userID uint64, refresh bool, at time.Time) neonModelBalance {
	at = at.UTC()
	if p == nil {
		return neonModelBalance{Currency: neonBalanceCNYCurrency, CheckedAt: at.Format(time.RFC3339), Message: neonBalanceNoModelMsg}
	}
	if !refresh {
		if cached, ok := p.balance.load(userID, at); ok {
			cached.Cached = true
			return cached
		}
	}
	out := p.checkModelBalance(ctx, userID, at)
	if out.Supported {
		// 成功查询与受控失败都缓存 60 秒，避免同一用户连点导致上游压力；
		// 需要立即重查时走 ?refresh=1。
		p.balance.store(userID, at, out)
	}
	return out
}

func (p *PersonalModel) checkModelBalance(ctx context.Context, userID uint64, at time.Time) neonModelBalance {
	out := neonModelBalance{Currency: neonBalanceCNYCurrency, CheckedAt: at.UTC().Format(time.RFC3339)}
	if p.db == nil {
		out.Message = neonBalanceNoModelMsg
		return out
	}
	row, key, err := p.key(ctx, userID)
	if err != nil {
		out.Message = neonBalanceBrokenMsg
		if errors.Is(err, errPersonalKeyRequired) {
			out.Message = neonBalanceNoModelMsg
		}
		return out
	}
	out = neonBalanceForProvider(out, row.Provider)
	if row.Provider != "deepseek" {
		return out
	}
	out.Supported = true
	out.ConsoleURL = neonDeepSeekConsoleURL
	balance, err := p.fetchDeepSeekBalance(ctx, row.BaseURL, key)
	if err != nil {
		out.ErrorCode = neonBalanceErrorCode(err)
		out.Message = neonBalanceFailedMsg
		if out.ErrorCode == "balance_invalid_response" {
			out.Message = neonBalanceInvalidMsg
		}
		return out
	}
	out.Currency = balance.Currency
	out.TotalBalance = balance.TotalBalance
	out.GrantedBalance = balance.GrantedBalance
	out.ToppedUpBalance = balance.ToppedUpBalance
	out.IsAvailable = balance.IsAvailable
	return out
}

// ---- 思辨热力图与成就聚合 ----

const neonActivityDayCount = 365

// neonShanghaiZone 固定 UTC+8。Asia/Shanghai 自 1991 年起无夏令时，
// 使用固定时区可避免容器缺少 tzdata 时聚合结果漂移。
var neonShanghaiZone = time.FixedZone("Asia/Shanghai", 8*60*60)

func neonActivityWindow(now time.Time) (start, end time.Time) {
	local := now.In(neonShanghaiZone)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, neonShanghaiZone)
	return today.AddDate(0, 0, -(neonActivityDayCount - 1)).UTC(), now.UTC()
}

// neonActivityRow 是单日聚合的中间结果（公开接口与本人接口共用）。
// SQL 中的 day_key 别名显式映射到 Date，避免与 SQL 关键字混淆。
type neonActivityRow struct {
	Date      string `gorm:"column:day_key"`
	Debates   int
	Rounds    int
	DojoCount int
	Chars     int
	Tokens    int
}

type neonActivityDay struct {
	Date      string `json:"date"`
	Debates   int    `json:"debates"`
	Rounds    int    `json:"rounds"`
	DojoCount int    `json:"dojo_count"`
	Chars     int    `json:"chars"`
	Level     int    `json:"level"`
}

type neonActivityDayPrivate struct {
	neonActivityDay
	Tokens int `json:"tokens"`
}

type neonActivitySummary struct {
	TotalChars       int     `json:"total_chars"`
	BestScore        float64 `json:"best_score"`
	CompletedDebates int     `json:"completed_debates"`
	LongestStreak    int     `json:"longest_streak"`
	CurrentStreak    int     `json:"current_streak"`
	ActiveDays       int     `json:"active_days"`
}

type neonActivitySummaryPrivate struct {
	neonActivitySummary
	TotalTokens      int     `json:"total_tokens"`
	EstimatedCostCNY float64 `json:"estimated_cost_cny"`
}

type neonUsageSceneSummary struct {
	Scene            string  `json:"scene"`
	Label            string  `json:"label"`
	Calls            int     `json:"calls"`
	InputTokens      int     `json:"input_tokens"`
	OutputTokens     int     `json:"output_tokens"`
	EstimatedCostCNY float64 `json:"estimated_cost_cny"`
}

// neonProfileActivity 是公开主页可返回的最小集合：
// 绝不包含 total_tokens、estimated_cost_cny、usage_by_scene 或 days[].tokens。
type neonProfileActivity struct {
	Summary neonActivitySummary `json:"summary"`
	Days    []neonActivityDay   `json:"days"`
}

type neonProfileActivityPrivate struct {
	Summary      neonActivitySummaryPrivate `json:"summary"`
	Days         []neonActivityDayPrivate   `json:"days"`
	UsageByScene []neonUsageSceneSummary    `json:"usage_by_scene"`
}

type neonActivityBase struct {
	activity     neonProfileActivity
	tokensByDate map[string]int
}

// mergeNeonActivityRows 合并各来源的按日聚合，生成升序日期列表；纯函数便于单测。
func mergeNeonActivityRows(groups ...[]neonActivityRow) []neonActivityRow {
	merged := make(map[string]neonActivityRow)
	for _, rows := range groups {
		for _, row := range rows {
			if row.Date == "" {
				continue
			}
			entry := merged[row.Date]
			entry.Date = row.Date
			entry.Debates += row.Debates
			entry.Rounds += row.Rounds
			entry.DojoCount += row.DojoCount
			entry.Chars += row.Chars
			entry.Tokens += row.Tokens
			merged[row.Date] = entry
		}
	}
	out := make([]neonActivityRow, 0, len(merged))
	for _, row := range merged {
		out = append(out, row)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out
}

// neonActivityLevel 把当日训练量映射到 0..4 级热力强度；纯函数便于单测。
func neonActivityLevel(row neonActivityRow) int {
	points := row.Debates*3 + row.Rounds + row.DojoCount + row.Chars/100
	switch {
	case points <= 0:
		if row.Date != "" {
			return 1
		}
		return 0
	case points <= 2:
		return 1
	case points <= 5:
		return 2
	case points <= 9:
		return 3
	default:
		return 4
	}
}

// neonActivityStreaks 计算最长连续活跃天数与当前连续天数。
// 当前连续允许“今天还没开始但昨天活跃”：此时从昨天向前数，不把连续记录清零。
func neonActivityStreaks(dates []string, now time.Time) (longest, current int) {
	active := make(map[string]bool, len(dates))
	parsed := make([]time.Time, 0, len(dates))
	for _, date := range dates {
		day, err := time.ParseInLocation("2006-01-02", date, neonShanghaiZone)
		if err != nil || active[date] {
			continue
		}
		active[date] = true
		parsed = append(parsed, day)
	}
	sort.Slice(parsed, func(i, j int) bool { return parsed[i].Before(parsed[j]) })
	run := 0
	var previous time.Time
	for _, day := range parsed {
		if !previous.IsZero() && day.Sub(previous) == 24*time.Hour {
			run++
		} else {
			run = 1
		}
		if run > longest {
			longest = run
		}
		previous = day
	}
	local := now.In(neonShanghaiZone)
	cursor := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, neonShanghaiZone)
	if !active[cursor.Format("2006-01-02")] {
		cursor = cursor.AddDate(0, 0, -1)
		if !active[cursor.Format("2006-01-02")] {
			return longest, 0
		}
	}
	for active[cursor.Format("2006-01-02")] {
		current++
		cursor = cursor.AddDate(0, 0, -1)
	}
	return longest, current
}

const neonActivityDebatesSQL = `
SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS day_key,
       CAST(COUNT(*) AS SIGNED) AS debates
FROM debates
WHERE user_id = ? AND created_at >= ? AND created_at < ?
GROUP BY day_key`

const neonActivityRoundsSQL = `
SELECT DATE_FORMAT(DATE_ADD(m.created_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS day_key,
       CAST(COUNT(*) AS SIGNED) AS rounds,
       CAST(COALESCE(SUM(CHAR_LENGTH(m.content)), 0) AS SIGNED) AS chars
FROM messages AS m
JOIN debate_turns AS t ON t.id = m.turn_id
JOIN debates AS d ON d.id = t.debate_id
WHERE d.user_id = ? AND m.role = 'user' AND m.created_at >= ? AND m.created_at < ?
GROUP BY day_key`

const neonActivityDojoSQL = `
SELECT DATE_FORMAT(DATE_ADD(rewarded_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS day_key,
       CAST(COUNT(*) AS SIGNED) AS dojo_count
FROM neon_dojo_attempts
WHERE user_id = ? AND rewarded_at IS NOT NULL AND rewarded_at >= ? AND rewarded_at < ?
GROUP BY day_key`

const neonActivityUsageSQL = `
SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS day_key,
       CAST(COALESCE(SUM(input_tokens + output_tokens), 0) AS SIGNED) AS tokens
FROM neon_usage_logs
WHERE user_id = ? AND created_at >= ? AND created_at < ?
GROUP BY day_key`

const neonActivitySummarySQL = `
SELECT CAST(COUNT(*) AS SIGNED) AS completed_debates,
       COALESCE((
           SELECT MAX(CAST(JSON_UNQUOTE(JSON_EXTRACT(v.result, '$.score.user_total')) AS DECIMAL(10, 2)))
           FROM neon_verdicts AS v
           JOIN debates AS d ON d.id = v.debate_id
           WHERE d.user_id = ? AND d.status = 'completed' AND JSON_VALID(v.result)
             AND JSON_EXTRACT(v.result, '$.score.user_total') IS NOT NULL
       ), 0) AS best_score
FROM debates
WHERE user_id = ? AND status = 'completed'`

const neonActivityCharsSQL = `
SELECT CAST(COALESCE(SUM(CHAR_LENGTH(m.content)), 0) AS SIGNED) AS total_chars
FROM messages AS m
JOIN debate_turns AS t ON t.id = m.turn_id
JOIN debates AS d ON d.id = t.debate_id
WHERE d.user_id = ? AND m.role = 'user'`

const neonActivityTokenSummarySQL = `
SELECT CAST(COALESCE(SUM(input_tokens + output_tokens), 0) AS SIGNED) AS total_tokens,
       COALESCE(SUM(estimated_cost_cny), 0) AS estimated_cost_cny
FROM neon_usage_logs
WHERE user_id = ?`

const neonActivityUsageBySceneSQL = `
SELECT scene,
       CAST(COUNT(*) AS SIGNED) AS calls,
       CAST(COALESCE(SUM(input_tokens), 0) AS SIGNED) AS input_tokens,
       CAST(COALESCE(SUM(output_tokens), 0) AS SIGNED) AS output_tokens,
       COALESCE(SUM(estimated_cost_cny), 0) AS estimated_cost_cny
FROM neon_usage_logs
WHERE user_id = ?
GROUP BY scene`

type neonActivitySummaryRow struct {
	CompletedDebates int
	BestScore        float64
}

type neonActivityTokenRow struct {
	TotalTokens      int
	EstimatedCostCNY float64
}

func readNeonActivityBase(tx *gorm.DB, userID uint64, now time.Time) (neonActivityBase, error) {
	out := neonActivityBase{
		activity:     neonProfileActivity{Summary: neonActivitySummary{}, Days: []neonActivityDay{}},
		tokensByDate: map[string]int{},
	}
	start, end := neonActivityWindow(now)
	var debates, rounds, dojo, usage []neonActivityRow
	if err := tx.Raw(neonActivityDebatesSQL, userID, start, end).Scan(&debates).Error; err != nil {
		return out, dependency(err, false)
	}
	if err := tx.Raw(neonActivityRoundsSQL, userID, start, end).Scan(&rounds).Error; err != nil {
		return out, dependency(err, false)
	}
	if err := tx.Raw(neonActivityDojoSQL, userID, start, end).Scan(&dojo).Error; err != nil {
		return out, dependency(err, false)
	}
	if err := tx.Raw(neonActivityUsageSQL, userID, start, end).Scan(&usage).Error; err != nil {
		return out, dependency(err, false)
	}
	dayRows := mergeNeonActivityRows(debates, rounds, dojo, usage)
	dates := make([]string, 0, len(dayRows))
	for _, row := range dayRows {
		out.activity.Days = append(out.activity.Days, neonActivityDay{
			Date: row.Date, Debates: row.Debates, Rounds: row.Rounds,
			DojoCount: row.DojoCount, Chars: row.Chars, Level: neonActivityLevel(row),
		})
		out.tokensByDate[row.Date] = row.Tokens
		dates = append(dates, row.Date)
	}
	var summaryRow neonActivitySummaryRow
	if err := tx.Raw(neonActivitySummarySQL, userID, userID).Scan(&summaryRow).Error; err != nil {
		return out, dependency(err, false)
	}
	var charsRow struct{ TotalChars int }
	if err := tx.Raw(neonActivityCharsSQL, userID).Scan(&charsRow).Error; err != nil {
		return out, dependency(err, false)
	}
	longest, current := neonActivityStreaks(dates, now)
	out.activity.Summary = neonActivitySummary{
		TotalChars: charsRow.TotalChars, BestScore: summaryRow.BestScore,
		CompletedDebates: summaryRow.CompletedDebates,
		LongestStreak:    longest, CurrentStreak: current, ActiveDays: len(dayRows),
	}
	return out, nil
}

// readNeonActivity 只读公开可展示的聚合结果；公共接口不触碰任何用量与财务字段。
func (r *Repository) readNeonActivity(ctx context.Context, userID uint64, now time.Time) (neonProfileActivity, error) {
	out := neonProfileActivity{Summary: neonActivitySummary{}, Days: []neonActivityDay{}}
	err := r.transaction(ctx, true, func(tx *gorm.DB) error {
		var count int64
		if err := tx.Table("users").Where("id = ?", userID).Count(&count).Error; err != nil {
			return dependency(err, false)
		}
		if count == 0 {
			return ErrNotFound
		}
		base, err := readNeonActivityBase(tx, userID, now)
		if err != nil {
			return err
		}
		out = base.activity
		return nil
	})
	return out, err
}

// readNeonOwnActivity 在公开聚合之上叠加本人可见的 Token/花费与分场景账本。
func (r *Repository) readNeonOwnActivity(ctx context.Context, userID uint64, now time.Time) (neonProfileActivityPrivate, error) {
	out := neonProfileActivityPrivate{
		Summary: neonActivitySummaryPrivate{}, Days: []neonActivityDayPrivate{},
		UsageByScene: []neonUsageSceneSummary{},
	}
	err := r.transaction(ctx, true, func(tx *gorm.DB) error {
		base, err := readNeonActivityBase(tx, userID, now)
		if err != nil {
			return err
		}
		var tokenRow neonActivityTokenRow
		if err := tx.Raw(neonActivityTokenSummarySQL, userID).Scan(&tokenRow).Error; err != nil {
			return dependency(err, false)
		}
		var sceneRows []neonUsageSceneSummary
		if err := tx.Raw(neonActivityUsageBySceneSQL, userID).Scan(&sceneRows).Error; err != nil {
			return dependency(err, false)
		}
		out.Summary = neonActivitySummaryPrivate{
			neonActivitySummary: base.activity.Summary,
			TotalTokens:         tokenRow.TotalTokens,
			EstimatedCostCNY:    tokenRow.EstimatedCostCNY,
		}
		for _, day := range base.activity.Days {
			out.Days = append(out.Days, neonActivityDayPrivate{neonActivityDay: day, Tokens: base.tokensByDate[day.Date]})
		}
		out.UsageByScene = orderNeonUsageScenes(sceneRows)
		return nil
	})
	return out, err
}

// orderNeonUsageScenes 按固定场景顺序返回账本；缺失场景补 0，未知场景追加在末尾。
func orderNeonUsageScenes(rows []neonUsageSceneSummary) []neonUsageSceneSummary {
	byScene := make(map[string]neonUsageSceneSummary, len(rows))
	for _, row := range rows {
		byScene[row.Scene] = row
	}
	out := make([]neonUsageSceneSummary, 0, len(neonUsageSceneOrder)+len(rows))
	for _, scene := range neonUsageSceneOrder {
		row := byScene[scene]
		row.Scene = scene
		row.Label = neonUsageSceneLabel(scene)
		out = append(out, row)
		delete(byScene, scene)
	}
	extras := make([]neonUsageSceneSummary, 0, len(byScene))
	for _, row := range byScene {
		row.Label = neonUsageSceneLabel(row.Scene)
		extras = append(extras, row)
	}
	sort.Slice(extras, func(i, j int) bool { return extras[i].Scene < extras[j].Scene })
	return append(out, extras...)
}

// registerNeonActivityRoutes 挂载本人热力图与公开主页热力图；公开路由绝不要求登录。
func (r *Repository) registerNeonActivityRoutes(group *gin.RouterGroup, a *auth.Handler) {
	activityError := func(c *gin.Context, err error) {
		if errors.Is(err, ErrInvalidRequest) || errors.Is(err, ErrNotFound) {
			serviceError(c, err)
			return
		}
		serviceError(c, dependency(err, false))
	}
	group.GET("/profile/activity", a.RequireAuth(), func(c *gin.Context) {
		current, ok := auth.CurrentUserFrom(c)
		if !ok {
			writeError(c, http.StatusUnauthorized, "unauthenticated", nil)
			return
		}
		out, err := r.readNeonOwnActivity(c.Request.Context(), current.User.ID, time.Now())
		if err != nil {
			activityError(c, err)
			return
		}
		writeData(c, http.StatusOK, out)
	})
	group.GET("/public/profiles/:user_id/activity", func(c *gin.Context) {
		userID, err := ParseID(c.Param("user_id"))
		if err != nil {
			activityError(c, ErrInvalidRequest)
			return
		}
		out, err := r.readNeonActivity(c.Request.Context(), userID, time.Now())
		if err != nil {
			activityError(c, err)
			return
		}
		writeData(c, http.StatusOK, out)
	})
}

// modelBalanceHandler 是 GET /api/v1/settings/model/balance 的入口。
// 无论上游是否可用都返回 200 与受控视图，前端弹窗可稳定展示。
func (h *Handler) modelBalanceHandler(c *gin.Context) {
	current, ok := auth.CurrentUserFrom(c)
	if !ok {
		writeError(c, http.StatusUnauthorized, "unauthenticated", nil)
		return
	}
	refresh := false
	if values := c.Request.URL.Query()["refresh"]; len(values) > 0 {
		refresh = values[0] == "1"
	}
	out := h.personalModel().modelBalance(c.Request.Context(), current.User.ID, refresh)
	writeData(c, http.StatusOK, out)
}
