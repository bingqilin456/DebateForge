package debate

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestInputBoundaries(t *testing.T) {
	for _, s := range []string{"0", "01", "+1", "18446744073709551616", "-1", ""} {
		if _, err := ParseID(s); err == nil {
			t.Errorf("accepted invalid id")
		}
	}
	if _, err := ParseID("18446744073709551615"); err != nil {
		t.Fatal(err)
	}
	for _, n := range []int{1, 2000, 2001} {
		_, err := ValidateSubmit(SubmitInput{RoundNo: 1, Content: strings.Repeat("𠮷", n), ClientRequestID: "550E8400-E29B-41D4-A716-446655440000"})
		if (err == nil) != (n <= 2000) {
			t.Fatalf("boundary %d", n)
		}
	}
	if _, err := ValidateSubmit(SubmitInput{RoundNo: 1, Content: "　\n\t", ClientRequestID: "550e8400-e29b-41d4-a716-446655440000"}); err == nil {
		t.Fatal("accepted whitespace")
	}
	if _, err := ValidateSubmit(SubmitInput{RoundNo: 1, Content: " \ufeff ", ClientRequestID: "550e8400-e29b-41d4-a716-446655440000"}); err == nil {
		t.Fatal("accepted mixed BOM whitespace")
	}
	for _, bad := range []uint64{0, ^uint64(0)} {
		if _, err := ValidateRetry(RetryInput{ExpectedAttemptVersion: bad}); err == nil {
			t.Fatalf("accepted invalid expected_attempt_version %d", bad)
		}
	}
	if _, err := ValidateRetry(RetryInput{ExpectedAttemptVersion: 1}); err != nil {
		t.Fatal(err)
	}
	page, size, err := ParsePagination(nil, nil)
	if err != nil || page != 1 || size != 20 {
		t.Fatalf("default pagination got page=%d size=%d err=%v", page, size, err)
	}
	page, size, err = ParsePagination([]string{"2"}, []string{"50"})
	if err != nil || page != 2 || size != 50 {
		t.Fatalf("custom pagination got page=%d size=%d err=%v", page, size, err)
	}
	for _, tc := range []struct {
		page, size []string
	}{
		{[]string{"0"}, nil},
		{[]string{"-1"}, nil},
		{[]string{"01"}, nil},
		{[]string{"1", "2"}, nil},
		{nil, []string{"0"}},
		{nil, []string{"51"}},
		{nil, []string{"abc"}},
		{nil, []string{"20", "30"}},
	} {
		if _, _, err := ParsePagination(tc.page, tc.size); err == nil {
			t.Fatalf("accepted invalid pagination page=%v size=%v", tc.page, tc.size)
		}
	}
}

func TestAdmissionSlotsQuotaAndRollback(t *testing.T) {
	now := time.Date(2026, 11, 8, 1, 0, 0, 0, time.UTC)
	gate := NewGate(func() time.Time { return now })
	p, err := gate.Acquire(1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = gate.Acquire(1); !errors.Is(err, ErrGenerationBusy) {
		t.Fatal("same user admitted twice")
	}
	q, err := gate.Acquire(2)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = gate.Acquire(3); !errors.Is(err, ErrGenerationBusy) {
		t.Fatal("third global admitted")
	}
	p.Finish(false)
	q.Finish(false)
	for i := 0; i < DailyGenerationAttempts; i++ {
		p, err = gate.Acquire(1)
		if err != nil {
			t.Fatal(err)
		}
		p.Finish(true)
		p.Finish(true)
	}
	// 日额度用尽与分钟防刷必须是不同业务码：前者当日不可恢复，后者按秒重试。
	if _, err = gate.Acquire(1); !errors.Is(err, ErrDailyQuotaExhausted) {
		t.Fatalf("daily quota not enforced or wrong code: %v", err)
	} else if f := (*Failure)(nil); !errors.As(err, &f) || f.Code != "daily_quota_exhausted" || f.Status != 429 || f.RetryAfter < 1 {
		t.Fatalf("daily quota failure shape: %+v", f)
	}
	now = now.Add(24 * time.Hour)
	p, err = gate.Acquire(1)
	if err != nil {
		t.Fatal(err)
	}
	p.Finish(false)
	for i := 0; i < 6; i++ {
		if err = gate.Request(1); err != nil {
			t.Fatal(err)
		}
	}
	if err = gate.Request(1); !errors.Is(err, ErrRateLimited) {
		t.Fatal("minute quota not enforced")
	} else if f := (*Failure)(nil); !errors.As(err, &f) || f.Code != "rate_limited" || f.Status != 429 {
		t.Fatalf("minute quota failure shape: %+v", f)
	}
	now = now.Add(time.Minute)
	if err = gate.Request(1); err != nil {
		t.Fatal(err)
	}
}

// 一次 Neon 全功能会话的实际调用量必须落在每日额度内，
// 否则会话后段的道场、修订等合法生成会被 429 误伤。
func TestNeonSessionFitsDailyGenerationBudget(t *testing.T) {
	if DailyGenerationAttempts != 100 {
		t.Fatalf("daily generation budget = %d, want 100", DailyGenerationAttempts)
	}
	now := time.Date(2026, 11, 8, 1, 0, 0, 0, time.UTC)
	gate := NewGate(func() time.Time { return now })
	// 4 轮生成 + 4 轮交锋图谱 + 3 个竞技场助攻 + 总结 + 3 席裁决 + 2 次重评 + 4 次道场。
	for i := 0; i < 24; i++ {
		p, err := gate.Acquire(1)
		if err != nil {
			t.Fatalf("第 %d 次生成被拒绝: %v", i+1, err)
		}
		p.Finish(true)
	}
}

// 道场连续取题/换题走训练入口的分钟上限，不受 V1 每分钟 6 次误伤。
func TestDojoTrainingRequestUsesTrainingMinuteLimit(t *testing.T) {
	now := time.Date(2026, 11, 8, 1, 0, 0, 0, time.UTC)
	gate := NewGate(func() time.Time { return now })
	for i := 0; i < perMinuteRequests; i++ {
		if err := gate.Request(1); err != nil {
			t.Fatal(err)
		}
	}
	if err := gate.Request(1); !errors.Is(err, ErrRateLimited) {
		t.Fatal("V1 minute limit not enforced")
	}
	for i := 0; i < 4; i++ {
		if err := gate.TrainingRequest(1); err != nil {
			t.Fatalf("道场训练入口被 V1 分钟上限阻断: %v", err)
		}
	}
}
