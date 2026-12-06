package debate

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

func TestNeonUsagePricingAndSceneCatalog(t *testing.T) {
	if got := neonUsageCostCNY("deepseek", "deepseek-chat", 1_000_000, 0, 1_000_000); got != 5 {
		t.Fatalf("deepseek chat 百万未命中输入/输出应为 ¥5，实际 %v", got)
	}
	if got := neonUsageCostCNY("deepseek", "deepseek-chat", 1_000_000, 800_000, 1_000_000); got != 3.56 {
		t.Fatalf("deepseek chat 80%% 缓存命中时百万输入/输出应为 ¥3.56，实际 %v", got)
	}
	if got := neonUsageCostCNY("deepseek", "deepseek-reasoner", 1_000_000, 0, 1_000_000); got != 20 {
		t.Fatalf("deepseek reasoner 百万输入/输出应为 ¥20，实际 %v", got)
	}
	if got := neonUsageCostCNY("openai", "gpt", 1_000_000, 0, 1_000_000); got != 90 {
		t.Fatalf("openai 保守参考价应为 ¥90，实际 %v", got)
	}
	if got := neonUsageCostCNY("custom", "unknown", 1_000_000, 0, 1_000_000); got != 40 {
		t.Fatalf("未知服务商保守参考价应为 ¥40，实际 %v", got)
	}

	now := time.Date(2026, 12, 1, 5, 30, 0, 0, time.FixedZone("UTC+8", 8*60*60))
	entry := newNeonUsageLog(7, neonSceneDebate, "deepseek", "deepseek-chat", ai.Usage{
		PromptTokens: ai.KnownCount(1_000), CompletionTokens: ai.KnownCount(500),
	}, now)
	if entry.InputTokens != 1_000 || entry.OutputTokens != 500 || entry.EstimatedCostCNY != 0.0035 {
		t.Fatalf("用量账本计算错误: %+v", entry)
	}
	totalOnly := newNeonUsageLog(7, neonSceneDebate, "deepseek", "deepseek-chat", ai.Usage{
		TotalTokens: ai.KnownCount(900),
	}, now)
	if totalOnly.InputTokens != 900 || totalOnly.OutputTokens != 0 || totalOnly.EstimatedCostCNY != 0.0018 {
		t.Fatalf("total_tokens-only 用量必须保守落入输入侧: %+v", totalOnly)
	}
	if !entry.CreatedAt.Equal(now) || entry.CreatedAt.Location() != time.UTC {
		t.Fatalf("账本时间必须转为 UTC: %v", entry.CreatedAt)
	}
	if got := neonUsageKnownTokens(ai.TokenCount{}); got != 0 {
		t.Fatalf("未知 token 必须按 0 记录，实际 %d", got)
	}
	if got := neonUsageKnownTokens(ai.KnownCount(-1)); got != 0 {
		t.Fatalf("负 token 必须按 0 记录，实际 %d", got)
	}
	if neonUsageRecordable(ai.Usage{}) {
		t.Fatal("没有任何已知 token 的失败调用不应被视为可记账")
	}
	successUsage := ai.Usage{PromptTokens: ai.KnownCount(12)}
	if got, ok := neonUsageForCall(successUsage, nil); !ok || got.PromptTokens.Value != 12 {
		t.Fatalf("成功调用应使用返回用量: %+v %v", got, ok)
	}
	errorUsage := ai.Usage{CompletionTokens: ai.KnownCount(7)}
	if got, ok := neonUsageForCall(ai.Usage{}, &ai.Error{Code: ai.CodeModelError, Usage: errorUsage}); !ok ||
		got.CompletionTokens.Value != 7 {
		t.Fatalf("受控错误应保留供应商已返回用量: %+v %v", got, ok)
	}
	if got, ok := neonUsageForCall(successUsage, &ai.Error{Code: ai.CodeModelError}); !ok || got.PromptTokens.Value != 12 {
		t.Fatalf("受控错误未带用量时应回退到部分结果: %+v %v", got, ok)
	}
	if _, ok := neonUsageForCall(successUsage, errors.New("uncontrolled")); ok {
		t.Fatal("非受控错误不应记账")
	}

	wantLabels := map[string]string{
		neonSceneDebate:      "对辩交锋",
		neonSceneAnnotation:  "行内批注",
		neonSceneVerdict:     "裁判团打分",
		neonSceneSummary:     "复盘总结",
		neonSceneArenaAssist: "队友与锦囊",
		neonSceneDojo:        "思辨道场",
		neonSceneRepractice:  "修订重评",
	}
	for scene, label := range wantLabels {
		if !neonUsageSceneValid(scene) || neonUsageSceneLabel(scene) != label {
			t.Fatalf("场景 %s 的中文标签或校验错误", scene)
		}
	}
	if neonUsageSceneValid("fake") {
		t.Fatal("未登记场景不应写入账本")
	}
}

func TestModelBalanceParsesDeepSeekResponse(t *testing.T) {
	body := []byte(`{
		"is_available": true,
		"balance_infos": [
			{"currency": "USD", "total_balance": "1.00", "granted_balance": "0.00", "topped_up_balance": "1.00"},
			{"currency": "CNY", "total_balance": "18.4200", "granted_balance": "0", "topped_up_balance": "18.42"}
		]
	}`)
	got, err := parseDeepSeekBalance(body)
	if err != nil {
		t.Fatalf("合法余额响应解析失败: %v", err)
	}
	if got.Currency != "CNY" || got.TotalBalance != "18.42" || got.GrantedBalance != "0.00" ||
		got.ToppedUpBalance != "18.42" || !got.IsAvailable {
		t.Fatalf("余额解析错误: %+v", got)
	}

	for _, invalid := range [][]byte{
		[]byte(`{}`),
		[]byte(`{"balance_infos":[]}`),
		[]byte(`{"balance_infos":[{"currency":"CNY","total_balance":"bad"}]}`),
		[]byte(`{"balance_infos":[{"currency":"CNY","total_balance":"-1"}]}`),
	} {
		_, err := parseDeepSeekBalance(invalid)
		var failure *neonBalanceFailure
		if !errors.As(err, &failure) || failure.code != "balance_invalid_response" {
			t.Fatalf("异常余额响应未折叠为受控错误: %s / %v", invalid, err)
		}
	}
}

func TestModelBalanceCacheHonorsSixtySecondTTL(t *testing.T) {
	var cache neonBalanceCache
	base := time.Date(2026, 12, 1, 5, 30, 0, 0, time.UTC)
	snapshot := neonModelBalance{Supported: true, Provider: "deepseek", TotalBalance: "18.42"}
	cache.store(42, base, snapshot)

	for _, tc := range []struct {
		name string
		at   time.Time
		want bool
	}{
		{"59 秒内命中", base.Add(59 * time.Second), true},
		{"恰好 60 秒过期", base.Add(60 * time.Second), false},
		{"时间倒退不命中", base.Add(-time.Nanosecond), false},
	} {
		got, ok := cache.load(42, tc.at)
		if ok != tc.want {
			t.Fatalf("%s: ok=%v want=%v", tc.name, ok, tc.want)
		}
		if ok && got.TotalBalance != snapshot.TotalBalance {
			t.Fatalf("%s: 缓存内容错误: %+v", tc.name, got)
		}
	}
	if _, ok := cache.load(99, base); ok {
		t.Fatal("缓存必须按 user_id 隔离")
	}

	model := &PersonalModel{}
	model.balance.store(42, base, snapshot)
	hit := model.modelBalanceAt(context.Background(), 42, false, base.Add(59*time.Second))
	if !hit.Cached || hit.TotalBalance != snapshot.TotalBalance {
		t.Fatalf("modelBalance 未返回 60 秒内的缓存: %+v", hit)
	}
	refreshed := model.modelBalanceAt(context.Background(), 42, true, base.Add(59*time.Second))
	if refreshed.Cached || refreshed.TotalBalance != "" || refreshed.Message != neonBalanceNoModelMsg {
		t.Fatalf("refresh=1 必须跳过缓存: %+v", refreshed)
	}
	expired := model.modelBalanceAt(context.Background(), 42, false, base.Add(60*time.Second))
	if expired.Cached || expired.TotalBalance != "" {
		t.Fatalf("60 秒后必须不再命中缓存: %+v", expired)
	}
}

func TestModelBalanceDeepSeekFetchAndControlledFailures(t *testing.T) {
	requests := make(chan *http.Request, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests <- r.Clone(r.Context())
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"is_available":true,"balance_infos":[{"currency":"CNY","total_balance":"18.42","granted_balance":"0.00","topped_up_balance":"18.42"}]}`)
	}))
	defer server.Close()

	model := &PersonalModel{client: server.Client()}
	got, err := model.fetchDeepSeekBalance(context.Background(), server.URL+"/v1/", "synthetic-secret-key")
	if err != nil {
		t.Fatalf("DeepSeek 余额查询失败: %v", err)
	}
	request := <-requests
	if request.URL.Path != "/user/balance" {
		t.Fatalf("余额接口路径错误: %+v", request)
	}
	if request.Header.Get("Authorization") != "Bearer synthetic-secret-key" {
		t.Fatal("未使用服务端解密后的 Key 发起请求")
	}
	if got.TotalBalance != "18.42" || !got.IsAvailable {
		t.Fatalf("余额响应错误: %+v", got)
	}

	authFailure := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = io.WriteString(w, "supplier-secret-detail")
	}))
	defer authFailure.Close()
	model.client = authFailure.Client()
	_, err = model.fetchDeepSeekBalance(context.Background(), authFailure.URL, "synthetic-secret-key")
	var failure *neonBalanceFailure
	if !errors.As(err, &failure) || failure.code != "balance_auth_failed" {
		t.Fatalf("认证失败未折叠为受控错误: %v", err)
	}
	if strings.Contains(err.Error(), "supplier-secret-detail") {
		t.Fatal("供应商原始错误泄漏到内部错误")
	}
}

func TestModelBalanceNonDeepSeekFallback(t *testing.T) {
	for provider, console := range map[string]string{
		"openai": neonOpenAIConsoleURL,
		"doubao": neonDoubaoConsoleURL,
		"custom": "",
	} {
		out := neonBalanceForProvider(neonModelBalance{Currency: "CNY"}, provider)
		if out.Supported || !out.Configured || out.Provider != provider || out.ConsoleURL != console ||
			out.Message != neonBalanceUnknownMsg {
			t.Fatalf("%s 降级响应错误: %+v", provider, out)
		}
	}
	unconfigured := (*PersonalModel)(nil).modelBalanceAt(context.Background(), 9, false, time.Date(2026, 12, 1, 5, 30, 0, 0, time.FixedZone("UTC+8", 8*60*60)))
	if unconfigured.Supported || unconfigured.Configured || unconfigured.CheckedAt != "2026-11-30T21:30:00Z" ||
		unconfigured.Message != neonBalanceNoModelMsg {
		t.Fatalf("未配置模型响应错误: %+v", unconfigured)
	}
}

func TestProfileActivityStreaks(t *testing.T) {
	now := time.Date(2026, 12, 4, 2, 0, 0, 0, time.UTC)
	dates := []string{"2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-01", "bad-date"}
	longest, current := neonActivityStreaks(dates, now)
	if longest != 4 || current != 4 {
		t.Fatalf("昨天活跃应保留当前连续 4 天，实际 longest=%d current=%d", longest, current)
	}

	longest, current = neonActivityStreaks(append(dates, "2026-12-04"), now)
	if longest != 5 || current != 5 {
		t.Fatalf("今天继续活跃应为 5 天，实际 longest=%d current=%d", longest, current)
	}

	longest, current = neonActivityStreaks([]string{"2026-12-01", "2026-12-03"}, now)
	if longest != 1 || current != 1 {
		t.Fatalf("断档后当前连续应为 1 天，实际 longest=%d current=%d", longest, current)
	}

	longest, current = neonActivityStreaks([]string{"2026-12-01"}, now)
	if longest != 1 || current != 0 {
		t.Fatalf("昨天与今天都未活跃时当前连续应为 0，实际 longest=%d current=%d", longest, current)
	}
}

func TestProfileActivityWindowUsesShanghaiCalendar(t *testing.T) {
	now := time.Date(2026, 12, 1, 5, 30, 0, 0, time.UTC)
	start, end := neonActivityWindow(now)
	wantStart := time.Date(2025, 12, 1, 16, 0, 0, 0, time.UTC)
	if !start.Equal(wantStart) || !end.Equal(now) {
		t.Fatalf("365 天窗口错误: start=%s end=%s", start, end)
	}
	if got := start.In(neonShanghaiZone).Format("2006-01-02"); got != "2025-12-02" {
		t.Fatalf("窗口起点应为上海 2025-12-02，实际 %s", got)
	}
	for _, tc := range []struct {
		row  neonActivityRow
		want int
	}{
		{neonActivityRow{}, 0},
		{neonActivityRow{Rounds: 1}, 1},
		{neonActivityRow{Date: "2026-12-01", Tokens: 42}, 1},
		{neonActivityRow{Debates: 4, Rounds: 5, DojoCount: 2}, 4},
	} {
		if got := neonActivityLevel(tc.row); got != tc.want {
			t.Fatalf("热力等级错误: row=%+v got=%d want=%d", tc.row, got, tc.want)
		}
	}
	for name, query := range map[string]string{
		"debates": neonActivityDebatesSQL,
		"rounds":  neonActivityRoundsSQL,
		"dojo":    neonActivityDojoSQL,
		"usage":   neonActivityUsageSQL,
	} {
		if !strings.Contains(query, "GROUP BY day_key") {
			t.Fatalf("%s 按日查询必须按同一 SELECT 别名分组，兼容 ONLY_FULL_GROUP_BY", name)
		}
	}
}

func TestProfileActivityPublicPayloadOmitsPrivateUsage(t *testing.T) {
	public := neonProfileActivity{
		Summary: neonActivitySummary{
			TotalChars: 1200, BestScore: 86.5, CompletedDebates: 4,
			LongestStreak: 7, CurrentStreak: 3, ActiveDays: 9,
		},
		Days: []neonActivityDay{{Date: "2026-12-01", Debates: 1, Rounds: 2, DojoCount: 1, Chars: 300, Level: 2}},
	}
	payload, err := json.Marshal(public)
	if err != nil {
		t.Fatal(err)
	}
	for _, forbidden := range []string{"total_tokens", "estimated_cost_cny", "usage_by_scene", `"tokens"`} {
		if strings.Contains(string(payload), forbidden) {
			t.Fatalf("公开活动响应泄漏私密字段 %q: %s", forbidden, payload)
		}
	}
	if !strings.Contains(string(payload), `"total_chars"`) || !strings.Contains(string(payload), `"level"`) {
		t.Fatalf("公开活动响应缺少成就字段: %s", payload)
	}

	summaryType := reflect.TypeOf(neonActivitySummary{})
	for _, forbidden := range []string{"TotalTokens", "EstimatedCostCNY"} {
		if _, ok := summaryType.FieldByName(forbidden); ok {
			t.Fatalf("公开 summary 结构不应包含 %s", forbidden)
		}
	}
	dayType := reflect.TypeOf(neonActivityDay{})
	if _, ok := dayType.FieldByName("Tokens"); ok {
		t.Fatal("公开每日结构不应包含 Tokens")
	}

	private := neonProfileActivityPrivate{
		Summary: neonActivitySummaryPrivate{
			neonActivitySummary: public.Summary,
			TotalTokens:         98765,
			EstimatedCostCNY:    1.23,
		},
		Days: []neonActivityDayPrivate{{
			neonActivityDay: public.Days[0],
			Tokens:          4321,
		}},
		UsageByScene: []neonUsageSceneSummary{{
			Scene: neonSceneDebate, Label: neonUsageSceneLabel(neonSceneDebate),
			Calls: 3, InputTokens: 1000, OutputTokens: 500, EstimatedCostCNY: 0.006,
		}},
	}
	privatePayload, err := json.Marshal(private)
	if err != nil {
		t.Fatal(err)
	}
	for _, privateField := range []string{"total_tokens", "estimated_cost_cny", "usage_by_scene", `"tokens"`} {
		if !strings.Contains(string(privatePayload), privateField) {
			t.Fatalf("本人活动响应缺少私密字段 %q: %s", privateField, privatePayload)
		}
	}
}

func TestProfileActivityUsageScenesUseStableLabels(t *testing.T) {
	rows := []neonUsageSceneSummary{
		{Scene: neonSceneVerdict, Calls: 2},
		{Scene: neonSceneDebate, Calls: 1},
		{Scene: "legacy_scene", Calls: 1},
	}
	ordered := orderNeonUsageScenes(rows)
	if len(ordered) != len(neonUsageSceneOrder)+1 {
		t.Fatalf("场景账本必须补齐七个标准场景并保留未知场景: %+v", ordered)
	}
	for i, scene := range neonUsageSceneOrder {
		if ordered[i].Scene != scene || ordered[i].Label != neonUsageSceneLabel(scene) {
			t.Fatalf("第 %d 个场景顺序或标签错误: %+v", i, ordered[i])
		}
	}
	if last := ordered[len(ordered)-1]; last.Scene != "legacy_scene" || last.Label != "legacy_scene" {
		t.Fatalf("未知场景应稳定追加在末尾: %+v", last)
	}
}
