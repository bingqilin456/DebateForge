package debate

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/bingqilin456/DebateForge/backend/internal/ai"
	"log/slog"
	"sync"
	"time"
)

type Service struct {
	store         Store
	generator     ai.Generator
	gate          *Gate
	logger        *slog.Logger
	leaseInterval time.Duration
	stopMu        sync.Mutex
	stopLease     chan struct{}
	startupDone   chan struct{}
	// 批注是独立能力：自己的开关、单个非阻塞分析槽与后台任务等待组。
	// 它与 Gate（正式发言/总结配额）完全分离，批注失败或繁忙绝不影响状态推进。
	annotationMu      sync.Mutex
	annotationEnabled bool
	annotationSlot    sync.Mutex
	annotationBusy    bool
	background        sync.WaitGroup
	// 复盘同样是独立能力：自己的开关，与批注、Gate 和后台任务完全分离。
	// 它只在用户显式请求时生成，没有自动触发或后台补跑。
	reviewMu           sync.Mutex
	reviewEnabled      bool
	trainingIssues     *IssueCardService
	trainingRepractice *Repractice
	arenaClashMu       sync.Mutex
	arenaClashCalls    map[arenaClashKey]*arenaClashCall
}

// ServiceOption 是服务构造选项，用于在不改动既有调用点的前提下装配可选依赖。
type ServiceOption func(*Service)

// WithLogger 注入服务启动配置的结构化日志器；nil 视为未配置，保持静默。
func WithLogger(logger *slog.Logger) ServiceOption {
	return func(s *Service) {
		if logger != nil {
			s.logger = logger
		}
	}
}

func NewService(store Store, generator ai.Generator, gate *Gate, opts ...ServiceOption) *Service {
	if gate == nil {
		gate = NewGate(nil)
	}
	service := &Service{store: store, generator: generator, gate: gate, leaseInterval: LeaseScanInterval}
	for _, opt := range opts {
		if opt != nil {
			opt(service)
		}
	}
	return service
}

// logAnnotation 只记录固定原因码、固定计数与服务端自有标识，不写入原文、模型输出、
// 模型给出的编号或理由、供应商字段或用户可控内容；未装配 logger 时退回进程默认日志。
func (s *Service) logAnnotation(ctx context.Context, reason, code string, turnID uint64, latency time.Duration, fields annotationLogFields) {
	if s == nil {
		return
	}
	logger := s.logger
	if logger == nil {
		// 未装配 logger 时退回进程默认日志，避免真实批注失败完全无迹可查。
		logger = slog.Default()
	}
	// 失败以 Warn 输出，保证常见的 Info 过滤器下仍能看到真实批注为何退化。
	level := slog.LevelInfo
	if code != "ok" {
		level = slog.LevelWarn
	}
	logger.LogAttrs(ctx, level, "模型批注调用",
		slog.String("reason_code", reason),
		slog.String("error_code", code),
		slog.String("prompt_version", fields.promptVersion),
		slog.Uint64("turn_id", turnID),
		slog.Int("candidates", fields.candidates),
		slog.Int("accepted", fields.accepted),
		slog.Int("unknown_fragment", fields.unknownFragment),
		slog.Int("invalid_fields", fields.invalidFields),
		slog.Int("duplicate", fields.duplicate),
		slog.Int("over_limit", fields.overLimit),
		slog.Int("unselectable_fragments", fields.unselectableFragments),
		slog.Int64("latency_ms", latency.Milliseconds()),
	)
}

func (s *Service) SetLeaseScanInterval(d time.Duration) {
	s.stopMu.Lock()
	defer s.stopMu.Unlock()
	s.leaseInterval = d
}

func (s *Service) RecoverExpiredLeases(ctx context.Context) (int, error) {
	if s == nil || s.store == nil {
		return 0, nil
	}
	n, err := s.store.RecoverExpiredLeases(ctx)
	if err != nil {
		return n, err
	}
	// 复盘表可能尚未部署，复盘功能也默认关闭：只有功能启用时才扫描这张新表，
	// 避免旧部署因缺表而在启动或定期回收中失败，也不影响旧原文与总结的读取。
	if !s.reviewsEnabled() {
		return n, nil
	}
	recovered, reviewErr := s.store.RecoverExpiredReviewLeases(ctx)
	return n + recovered, reviewErr
}

// StartLeaseRecovery 在服务启动时立即执行一次过期租约扫描，并按固定间隔（默认 30 秒）循环回收。
func (s *Service) StartLeaseRecovery(interval time.Duration) {
	s.stopMu.Lock()
	if interval <= 0 {
		interval = s.leaseInterval
	}
	if interval <= 0 {
		interval = LeaseScanInterval
	}
	if s.stopLease != nil {
		close(s.stopLease)
	}
	stop := make(chan struct{})
	done := make(chan struct{})
	s.stopLease = stop
	s.startupDone = done
	s.stopMu.Unlock()

	go func() {
		defer func() {
			if done != nil {
				close(done)
			}
		}()
		if _, err := s.RecoverExpiredLeases(context.Background()); err != nil && errors.Is(err, sql.ErrConnDone) {
			return
		}
		close(done)
		done = nil
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
				if _, err := s.RecoverExpiredLeases(context.Background()); err != nil && errors.Is(err, sql.ErrConnDone) {
					return
				}
			}
		}
	}()
}

func (s *Service) StopLeaseRecovery() {
	s.stopMu.Lock()
	defer s.stopMu.Unlock()
	if s.stopLease != nil {
		close(s.stopLease)
		s.stopLease = nil
	}
}

func (s *Service) waitStartupScan(ctx context.Context) error {
	s.stopMu.Lock()
	done := s.startupDone
	s.stopMu.Unlock()
	if done == nil {
		return nil
	}
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Create 是创建会话的规则入口：严格二选一、立场与流派在调用仓储前校验；
// 归属取自认证会话的 uid，赛制恒为服务端固定值，均不从请求接收。
func (s *Service) Create(ctx context.Context, uid uint64, in CreateInput) (Debate, error) {
	if uid == 0 {
		return Debate{}, ErrInvalidRequest
	}
	in, err := ValidateCreateInput(in)
	if err != nil {
		return Debate{}, err
	}
	if err := s.waitStartupScan(ctx); err != nil {
		return Debate{}, dependency(err, false)
	}
	return s.store.Create(ctx, uid, in)
}
func (s *Service) List(ctx context.Context, uid uint64, page, pageSize int) (DebateList, error) {
	if uid == 0 || page < 1 || page > MaxPage || pageSize < 1 || pageSize > MaxPageSize {
		return DebateList{}, ErrInvalidRequest
	}
	if err := s.waitStartupScan(ctx); err != nil {
		return DebateList{}, dependency(err, false)
	}
	return s.store.List(ctx, uid, page, pageSize)
}
func (s *Service) Detail(ctx context.Context, uid, id uint64) (Detail, error) {
	if err := s.waitStartupScan(ctx); err != nil {
		return Detail{}, dependency(err, false)
	}
	return s.store.Detail(ctx, uid, id)
}
func (s *Service) GetSummary(ctx context.Context, uid, id uint64) (SummaryStatus, error) {
	if err := s.waitStartupScan(ctx); err != nil {
		return SummaryStatus{}, dependency(err, false)
	}
	summary, err := s.store.GetSummary(ctx, uid, id)
	if err != nil {
		return SummaryStatus{}, err
	}
	return summary.DTO(), nil
}
func turnData(d Detail, t Turn) TurnData {
	return TurnData{t.DTO(), d.Debate.CompletedRounds, "/api/v1/debates/" + formatID(d.Debate.ID), d.Debate.Status}
}
func failedDetails(d Debate, t Turn) *FailureDetails {
	return &FailureDetails{TurnID: formatID(t.ID), Status: "failed", AttemptVersion: t.AttemptVersion, QueryURL: "/api/v1/debates/" + formatID(d.ID)}
}
func failedSummaryDetails(d Debate, sum Summary) *FailureDetails {
	return &FailureDetails{Status: "failed", AttemptVersion: sum.AttemptVersion, QueryURL: "/api/v1/debates/" + formatID(d.ID) + "/summary"}
}

func (s *Service) Submit(ctx context.Context, uid, id uint64, in SubmitInput) (TurnData, int, error) {
	if err := s.gate.Request(uid); err != nil {
		return TurnData{}, 0, err
	}
	return s.submit(ctx, uid, id, in)
}

func (s *Service) Retry(ctx context.Context, uid, debateID, turnID uint64, in RetryInput) (TurnData, int, error) {
	if err := s.gate.Request(uid); err != nil {
		return TurnData{}, 0, err
	}
	return s.retry(ctx, uid, debateID, turnID, in)
}

func (s *Service) Summary(ctx context.Context, uid, debateID uint64, in SummaryInput) (SummaryStatus, int, error) {
	if err := s.gate.Request(uid); err != nil {
		return SummaryStatus{}, 0, err
	}
	return s.summary(ctx, uid, debateID, in)
}

// submit 由已完成 HTTP 防刷计数的 Handler 调用，避免有效请求被重复计数。
func (s *Service) submit(ctx context.Context, uid, id uint64, in SubmitInput) (TurnData, int, error) {
	return s.submitTurn(ctx, uid, id, in, nil)
}

// 流式只替换生成与临时输出，认领、配额、版本和最终事务共用同一路径。
type turnStream struct {
	start func(string) error
	delta func(string) error
}

func (s *Service) submitTurn(ctx context.Context, uid, id uint64, in SubmitInput, stream *turnStream) (TurnData, int, error) {
	in, err := ValidateSubmit(in)
	if err != nil {
		return TurnData{}, 0, err
	}
	if err := s.waitStartupScan(ctx); err != nil {
		return TurnData{}, 0, dependency(err, false)
	}
	return runClaimedTurn(s.gate, uid, func(admit func() error) (Detail, bool, error) {
		return s.store.Claim(ctx, uid, id, in, admit)
	}, func(d Detail) (TurnData, int, error) {
		if len(d.Turns) != 1 {
			return TurnData{}, 0, dependency(nil, false)
		}
		turn := d.Turns[0]
		switch turn.Status {
		case "completed":
			return turnData(d, turn), 200, nil
		case "generating":
			return turnData(d, turn), 202, nil
		case "failed":
			return TurnData{}, 0, &Failure{Code: "turn_failed", Status: 409, Cause: ErrTurnFailed, Details: failedDetails(d.Debate, turn)}
		}
		return TurnData{}, 0, dependency(nil, false)
	}, func(d Detail) (TurnData, int, error) {
		if stream != nil {
			if len(d.Turns) == 0 {
				return TurnData{}, 0, dependency(nil, false)
			}
			turn := d.Turns[len(d.Turns)-1]
			if err := stream.start(formatID(turn.ID)); err != nil {
				return TurnData{}, 0, s.saveFailure(ctx, uid, d.Debate, turn, "generation_cancelled", 503, ai.Usage{}, ai.Metadata{}, err)
			}
			return s.runTurnGeneration(ctx, uid, d, 201, stream.delta)
		}
		return s.runTurnGeneration(ctx, uid, d, 201, nil)
	})
}

// runClaimedTurn 是普通和流式发言共用的认领入口。各赛制在事务内定位自己的一步，
// 这里统一处理认领、幂等重放、并发槽归还与提交结果未知时的额度。
func runClaimedTurn[D, R any](gate *Gate, uid uint64, claim func(func() error) (D, bool, error), replay, complete func(D) (R, int, error)) (R, int, error) {
	var permit *Permit
	consumed := false
	defer func() { permit.Finish(consumed) }()
	data, fresh, err := claim(func() error {
		var err error
		permit, err = gate.Acquire(uid)
		return err
	})
	if err != nil {
		var failure *Failure
		consumed = errors.As(err, &failure) && failure.CommitUnknown
		var zero R
		return zero, 0, err
	}
	consumed = fresh
	if !fresh {
		return replay(data)
	}
	return complete(data)
}

// retry 仅在 status=failed 且 expected_attempt_version 匹配时认领并复用已存原文重新生成。
func (s *Service) retry(ctx context.Context, uid, debateID, turnID uint64, in RetryInput) (TurnData, int, error) {
	in, err := ValidateRetry(in)
	if err != nil {
		return TurnData{}, 0, err
	}
	if err := s.waitStartupScan(ctx); err != nil {
		return TurnData{}, 0, dependency(err, false)
	}
	var permit *Permit
	consumed := false
	defer func() { permit.Finish(consumed) }()
	d, fresh, err := s.store.ClaimRetry(ctx, uid, debateID, turnID, in.ExpectedAttemptVersion, func() error { var e error; permit, e = s.gate.Acquire(uid); return e })
	if err != nil {
		var f *Failure
		if errors.As(err, &f) && f.CommitUnknown {
			consumed = true
		}
		return TurnData{}, 0, err
	}
	if !fresh {
		if len(d.Turns) != 1 {
			return TurnData{}, 0, dependency(nil, false)
		}
		turn := d.Turns[0]
		switch turn.Status {
		case "completed":
			return turnData(d, turn), 200, nil
		case "generating":
			return turnData(d, turn), 202, nil
		case "failed":
			return TurnData{}, 0, &Failure{Code: "attempt_version_conflict", Status: 409, Cause: ErrAttemptVersionConflict, Details: failedDetails(d.Debate, turn)}
		}
		return TurnData{}, 0, dependency(nil, false)
	}
	consumed = true
	return s.runGeneration(ctx, uid, d, 200)
}

// summary 负责 completed 会话的结构化总结首次生成、幂等重放与显式重试。
func (s *Service) summary(ctx context.Context, uid, debateID uint64, in SummaryInput) (SummaryStatus, int, error) {
	in, err := ValidateSummaryInput(in)
	if err != nil {
		return SummaryStatus{}, 0, err
	}
	if err := s.waitStartupScan(ctx); err != nil {
		return SummaryStatus{}, 0, dependency(err, false)
	}
	var permit *Permit
	consumed := false
	defer func() { permit.Finish(consumed) }()
	d, fresh, err := s.store.ClaimSummary(ctx, uid, debateID, in, func() error { var e error; permit, e = s.gate.Acquire(uid); return e })
	if err != nil {
		var f *Failure
		if errors.As(err, &f) && f.CommitUnknown {
			consumed = true
		}
		return SummaryStatus{}, 0, err
	}
	if d.Summary == nil {
		return SummaryStatus{}, 0, dependency(nil, false)
	}
	summary := *d.Summary
	if !fresh {
		switch summary.Status {
		case "completed":
			return summary.DTO(), 200, nil
		case "generating":
			return summary.DTO(), 202, nil
		case "failed":
			if in.Retry {
				return SummaryStatus{}, 0, &Failure{Code: "attempt_version_conflict", Status: 409, Cause: ErrAttemptVersionConflict, Details: failedSummaryDetails(d.Debate, summary)}
			}
			return summary.DTO(), 200, nil
		}
		return SummaryStatus{}, 0, dependency(nil, false)
	}
	consumed = true
	successStatus := 201
	if in.Retry {
		successStatus = 200
	}
	return s.runSummaryGeneration(ctx, uid, d, successStatus)
}

func (s *Service) runSummaryGeneration(ctx context.Context, uid uint64, d Detail, successStatus int) (SummaryStatus, int, error) {
	mode := ai.Mode(d.Debate.Mode)
	rounds, e := ai.RoundsFor(mode)
	if e != nil {
		return SummaryStatus{}, 0, dependency(e, false)
	}
	if d.Summary == nil || len(d.Turns) != rounds {
		return SummaryStatus{}, 0, dependency(nil, false)
	}
	summary := *d.Summary
	completedTurns := make([]ai.CompletedTurn, 0, rounds)
	for i := 0; i < rounds; i++ {
		pt := d.Turns[i]
		if !validCompletedTurn(pt, i+1, d.Debate.FinalRoundUserOnly(i+1)) {
			return SummaryStatus{}, 0, dependency(nil, false)
		}
		entry := ai.CompletedTurn{
			RoundNo:          pt.RoundNo,
			UserContent:      pt.Messages[0].Content,
			AssistantContent: "",
		}
		if len(pt.Messages) == 2 {
			entry.AssistantContent = pt.Messages[1].Content
		}
		completedTurns = append(completedTurns, entry)
	}
	result, genErr := s.generateSummary(ctx, ai.SummaryRequest{
		ForceFake:      hasFakeArenaReply(d.Turns) || practiceForcesFake(ctx, s.generator, uid, d.Debate.Practice),
		UserID:         uid,
		Mode:           mode,
		Topic:          ai.Topic{Title: d.Debate.TopicTitleSnapshot, Description: d.Debate.TopicDescriptionSnapshot},
		UserStance:     ai.Stance(d.Debate.UserStance),
		Turns:          completedTurns,
		Custom:         d.Debate.Custom(),
		OpeningContent: d.Debate.CompletedOpening(),
	})
	if s.demoAnnotationsEnabled() {
		// 等总结释放同一账号的调用槽。批注独立取证，能否调用仍由费用账本判定。
		defer s.thenAnnotate(uid, d.Debate, d.Turns[rounds-1])
	}
	if genErr == nil {
		var parsed ai.Summary
		if result.ContentJSON != "" {
			parsed, genErr = ai.ParseSummary(result.ContentJSON)
		} else {
			genErr = ai.ValidateSummary(result.Summary)
			parsed = result.Summary
		}
		if genErr == nil {
			canonical, mErr := json.Marshal(parsed)
			if mErr != nil || len(canonical) > ai.MaxSummaryJSONBytes {
				genErr = &ai.Error{Code: ai.CodeModelError, Message: "总结 JSON 序列化无效或超过大小上限"}
			} else {
				result.Summary = parsed
				result.ContentJSON = string(canonical)
				if result.SchemaVersion <= 0 {
					result.SchemaVersion = ai.SummarySchemaVersion
				}
			}
		}
		if failure, ok := genErr.(*ai.Error); ok {
			clone := *failure
			clone.Usage = result.Usage
			clone.Metadata = result.Metadata
			genErr = &clone
		}
	}
	if ctx.Err() != nil {
		genErr = summaryContextError(genErr, result, ctx.Err())
	}
	if genErr != nil {
		code, status, usage, meta := classifyFailure(ctx, genErr)
		return SummaryStatus{}, 0, s.saveSummaryFailure(ctx, uid, d.Debate, summary, code, status, usage, meta, genErr)
	}
	completed, e := s.store.CompleteSummary(ctx, uid, d.Debate, summary, result)
	if e != nil {
		var failure *Failure
		if errors.As(e, &failure) && failure.CommitUnknown {
			return SummaryStatus{}, 0, dependency(e, true)
		}
		code, status := "dependency_unavailable", 503
		if ctx.Err() != nil {
			code, status, _, _ = classifyFailure(ctx, summaryContextError(nil, result, ctx.Err()))
		}
		return SummaryStatus{}, 0, s.saveSummaryFailure(ctx, uid, d.Debate, summary, code, status, result.Usage, result.Metadata, e)
	}
	return completed.DTO(), successStatus, nil
}

func (s *Service) runGeneration(ctx context.Context, uid uint64, d Detail, successStatus int) (TurnData, int, error) {
	return s.runTurnGeneration(ctx, uid, d, successStatus, nil)
}

func (s *Service) runTurnGeneration(ctx context.Context, uid uint64, d Detail, successStatus int, emit func(string) error) (TurnData, int, error) {
	if len(d.Turns) == 0 {
		return TurnData{}, 0, dependency(nil, false)
	}
	turn := d.Turns[len(d.Turns)-1]
	if len(d.Turns) != turn.RoundNo || len(turn.Messages) == 0 || turn.Messages[0].Role != "user" {
		return TurnData{}, 0, dependency(nil, false)
	}
	// 用户持反方且正方先发言时，最后一轮是用户的反方结辩：
	// 不再生成 AI 的第 N+1 次发言，直接完成本轮与会话并触发批注。
	if d.Debate.FinalRoundUserOnly(turn.RoundNo) {
		completed, e := s.store.CompleteUserOnly(ctx, uid, d.Debate, turn, s.annotationsEnabled())
		if e != nil {
			var failure *Failure
			if errors.As(e, &failure) && failure.CommitUnknown {
				return TurnData{}, 0, dependency(e, true)
			}
			// 与普通写回一致：确定失败时把轮次标记为 failed，避免轮次停在
			// generating 直到租约过期，用户无法重试同一请求。
			code, status := "dependency_unavailable", 503
			if ctx.Err() != nil {
				code, status, _, _ = classifyFailure(ctx, generationContextError(nil, ai.Result{}, ctx.Err()))
			}
			return TurnData{}, 0, s.saveFailure(ctx, uid, d.Debate, turn, code, status, ai.Usage{}, ai.Metadata{}, e)
		}
		if !s.demoAnnotationsEnabled() || completed.Debate.Status != "completed" {
			s.thenAnnotate(uid, completed.Debate, completed.Turns[0])
		}
		return turnData(completed, completed.Turns[0]), successStatus, nil
	}
	completedTurns := make([]ai.CompletedTurn, 0, turn.RoundNo-1)
	for i := 0; i < len(d.Turns)-1; i++ {
		pt := d.Turns[i]
		if pt.RoundNo != i+1 || len(pt.Messages) != 2 || pt.Messages[0].Role != "user" || pt.Messages[1].Role != "assistant" {
			return TurnData{}, 0, dependency(nil, false)
		}
		completedTurns = append(completedTurns, ai.CompletedTurn{
			RoundNo:          pt.RoundNo,
			UserContent:      pt.Messages[0].Content,
			AssistantContent: pt.Messages[1].Content,
		})
	}
	var opponentPersona string
	if d.Debate.OpponentPersonaSnapshot != nil {
		opponentPersona = *d.Debate.OpponentPersonaSnapshot
	}
	result, genErr := s.generateTurn(ctx, ai.Request{
		OpponentPersona: opponentPersona,
		RequireReal:     hasRealArenaReply(d.Turns[:len(d.Turns)-1]),
		ForceFake:       hasFakeArenaReply(d.Turns[:len(d.Turns)-1]) || practiceForcesFake(ctx, s.generator, uid, d.Debate.Practice),
		UserID:          uid,
		Mode:            ai.Mode(d.Debate.Mode),
		AIStyle:         ai.AIStyle(d.Debate.AIStyle),
		Difficulty:      d.Debate.Difficulty,
		CupStage:        d.Debate.CupStage,
		Topic:           ai.Topic{Title: d.Debate.TopicTitleSnapshot, Description: d.Debate.TopicDescriptionSnapshot},
		UserStance:      ai.Stance(d.Debate.UserStance),
		RoundNo:         turn.RoundNo,
		CompletedTurns:  completedTurns,
		UserContent:     turn.Messages[0].Content,
		// topic_id 为空即自定义语义：题目原文只作为 user 数据段外发。
		Custom:               d.Debate.Custom(),
		OpeningContent:       d.Debate.CompletedOpening(),
		AISpeaksAfterOpening: d.Debate.AISpeaksAfterOpening(),
	}, emit)
	if genErr == nil {
		genErr = ai.ValidateReply(result.Content)
		if failure, ok := genErr.(*ai.Error); ok {
			clone := *failure
			clone.Usage = result.Usage
			clone.Metadata = result.Metadata
			genErr = &clone
		}
	}
	if ctx.Err() != nil {
		genErr = generationContextError(genErr, result, ctx.Err())
	}
	if genErr != nil {
		code, status, usage, meta := classifyFailure(ctx, genErr)
		return TurnData{}, 0, s.saveFailure(ctx, uid, d.Debate, turn, code, status, usage, meta, genErr)
	}
	completed, e := s.store.Complete(ctx, uid, d.Debate, turn, result, s.annotationsEnabled())
	if e != nil {
		var failure *Failure
		if errors.As(e, &failure) && failure.CommitUnknown {
			// 可能已经完成，不能把未知提交结果当成确定回滚或失败。
			return TurnData{}, 0, dependency(e, true)
		}
		code, status := "dependency_unavailable", 503
		if ctx.Err() != nil {
			code, status, _, _ = classifyFailure(ctx, generationContextError(nil, result, ctx.Err()))
		}
		return TurnData{}, 0, s.saveFailure(ctx, uid, d.Debate, turn, code, status, result.Usage, result.Metadata, e)
	}
	// 批注只在最终事务提交成功之后安排一次；不阻塞响应，也不改变返回结果。
	if !s.demoAnnotationsEnabled() || completed.Debate.Status != "completed" {
		s.thenAnnotate(uid, completed.Debate, completed.Turns[0])
	}
	return turnData(completed, completed.Turns[0]), successStatus, nil
}
func (s *Service) generate(ctx context.Context, req ai.Request) (result ai.Result, err error) {
	return s.generateTurn(ctx, req, nil)
}

func (s *Service) generateTurn(ctx context.Context, req ai.Request, emit func(string) error) (result ai.Result, err error) {
	callCtx, cancel := context.WithTimeout(ctx, ai.DefaultModelTimeout)
	defer cancel()
	defer func() {
		if recover() != nil {
			result = ai.Result{}
			err = &ai.Error{Code: ai.CodeModelError, Message: "模型调用失败"}
		}
	}()
	if s.generator == nil {
		return result, &ai.Error{Code: ai.CodeModelUnavailable}
	}
	if emit == nil {
		result, err = s.generator.Generate(callCtx, req)
	} else if generator, ok := s.generator.(ai.StreamGenerator); ok {
		pending := ""
		started := false
		result, err = generator.Stream(callCtx, req, func(chunk string) error {
			if started {
				return emit(chunk)
			}
			pending += chunk
			text, ready := cleanReplyPrefix(pending, false)
			if !ready {
				return nil
			}
			started = true
			return emit(text)
		})
		if err == nil && !started {
			if text, _ := cleanReplyPrefix(pending, true); text != "" {
				err = emit(text)
			}
		}
	} else {
		err = &ai.Error{Code: ai.CodeModelUnavailable}
	}
	if callCtx.Err() != nil {
		err = generationContextError(err, result, callCtx.Err())
	}
	result.Content, _ = cleanReplyPrefix(result.Content, true)
	return
}

func (s *Service) generateSummary(ctx context.Context, req ai.SummaryRequest) (result ai.SummaryResult, err error) {
	callCtx, cancel := context.WithTimeout(ctx, ai.DefaultModelTimeout)
	defer cancel()
	defer func() {
		if recover() != nil {
			result = ai.SummaryResult{}
			err = &ai.Error{Code: ai.CodeModelError, Message: "模型总结调用失败"}
		}
	}()
	if s.generator == nil {
		return result, &ai.Error{Code: ai.CodeModelUnavailable}
	}
	sg, ok := s.generator.(ai.SummaryGenerator)
	if !ok {
		return result, &ai.Error{Code: ai.CodeModelUnavailable}
	}
	result, err = sg.GenerateSummary(callCtx, req)
	if callCtx.Err() != nil {
		err = summaryContextError(err, result, callCtx.Err())
	}
	return
}

func summaryContextError(err error, result ai.SummaryResult, reason error) error {
	usage, meta := result.Usage, result.Metadata
	var original *ai.Error
	if errors.As(err, &original) {
		usage, meta = original.Usage, original.Metadata
	}
	code := ai.CodeModelCanceled
	if errors.Is(reason, context.DeadlineExceeded) {
		code = ai.CodeModelTimeout
	}
	return (&ai.Error{Code: code, Message: "生成请求已中断", Usage: usage, Metadata: meta}).WithCause(errors.Join(reason, err))
}

func (s *Service) saveSummaryFailure(ctx context.Context, uid uint64, d Debate, sum Summary, code string, status int, usage ai.Usage, meta ai.Metadata, cause error) error {
	cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer stop()
	saved, err := s.store.FailSummary(cleanup, uid, d, sum, code, usage, meta)
	if err != nil {
		return dependency(errors.Join(err, cause), false)
	}
	return &Failure{Code: codeForHTTP(code), Status: status, Cause: cause, Details: failedSummaryDetails(d, saved)}
}

// 分类不能覆盖已知计费用量；Error 与成功 Result 均可能携带供应商已返回的数据。
func generationContextError(err error, result ai.Result, reason error) error {
	usage, meta := result.Usage, result.Metadata
	var original *ai.Error
	if errors.As(err, &original) {
		usage, meta = original.Usage, original.Metadata
	}
	code := ai.CodeModelCanceled
	if errors.Is(reason, context.DeadlineExceeded) {
		code = ai.CodeModelTimeout
	}
	return (&ai.Error{Code: code, Message: "生成请求已中断", Usage: usage, Metadata: meta}).WithCause(errors.Join(reason, err))
}
func (s *Service) saveFailure(ctx context.Context, uid uint64, d Debate, t Turn, code string, status int, usage ai.Usage, meta ai.Metadata, cause error) error {
	// 生成阶段和确定回滚的最终写回都在取消后尽力落库，仍由状态/版本保护。
	cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer stop()
	saved, err := s.store.Fail(cleanup, uid, d, t, code, usage, meta)
	if err != nil {
		return dependency(errors.Join(err, cause), false)
	}
	return &Failure{Code: codeForHTTP(code), Status: status, Cause: cause, Details: failedDetails(d, saved)}
}
func classifyFailure(ctx context.Context, err error) (string, int, ai.Usage, ai.Metadata) {
	code, status := "model_error", 502
	var usage ai.Usage
	var meta ai.Metadata
	var e *ai.Error
	if errors.As(err, &e) {
		usage, meta = e.Usage, e.Metadata
		switch e.Code {
		case ai.CodeModelTimeout:
			code, status = "model_timeout", 504
		case ai.CodeModelUnavailable, ai.CodeQuotaExceeded, ai.CodeRateLimited:
			code, status = "model_unavailable", 503
		case ai.CodeModelCanceled:
			code, status = "generation_cancelled", 503
		}
	}
	if errors.Is(err, context.DeadlineExceeded) {
		code, status = "model_timeout", 504
	}
	if errors.Is(err, context.Canceled) || errors.Is(ctx.Err(), context.Canceled) {
		code, status = "generation_cancelled", 503
	}
	return code, status, usage, meta
}
func codeForHTTP(code string) string {
	if code == "generation_cancelled" {
		return "model_unavailable"
	}
	return code
}
