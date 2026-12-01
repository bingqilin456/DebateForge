package debate

import (
	"context"
	"errors"
	"time"

	"github.com/bingqilin456/DebateForge/backend/internal/ai"
)

type openingStore interface {
	ClaimOpening(context.Context, uint64, uint64, func() error) (Detail, bool, error)
	CompleteOpening(context.Context, uint64, Debate, string, string) (Debate, error)
	FailOpening(context.Context, uint64, Debate) error
}

// opening 只在“用户持反方且正方先发言”的会话上生成正方一辩开篇立论。
// 已完成返回 200，正在生成返回 202，新生成成功返回 201。
func (s *Service) opening(ctx context.Context, uid, id uint64) (DebateDTO, int, error) {
	if uid == 0 || id == 0 {
		return DebateDTO{}, 0, ErrInvalidRequest
	}
	if err := s.waitStartupScan(ctx); err != nil {
		return DebateDTO{}, 0, dependency(err, false)
	}
	store, ok := s.store.(openingStore)
	if !ok {
		return DebateDTO{}, 0, dependency(nil, false)
	}
	var permit *Permit
	consumed := false
	defer func() { permit.Finish(consumed) }()
	d, fresh, err := store.ClaimOpening(ctx, uid, id, func() error {
		var e error
		permit, e = s.gate.Acquire(uid)
		return e
	})
	if err != nil {
		var failure *Failure
		if errors.As(err, &failure) && failure.CommitUnknown {
			consumed = true
		}
		return DebateDTO{}, 0, err
	}
	switch d.Debate.OpeningStatus {
	case "completed":
		return d.Debate.DTO(), 200, nil
	case "generating":
		if !fresh {
			return d.Debate.DTO(), 202, nil
		}
	}
	if !fresh {
		return DebateDTO{}, 0, dependency(nil, false)
	}
	consumed = true

	persona := ""
	if d.Debate.OpponentPersonaSnapshot != nil {
		persona = *d.Debate.OpponentPersonaSnapshot
	}
	result, genErr := s.generate(ctx, ai.Request{
		Opening:         true,
		UserID:          uid,
		Mode:            ai.Mode(d.Debate.Mode),
		AIStyle:         ai.AIStyle(d.Debate.AIStyle),
		Difficulty:      d.Debate.Difficulty,
		CupStage:        d.Debate.CupStage,
		OpponentPersona: persona,
		Topic:           ai.Topic{Title: d.Debate.TopicTitleSnapshot, Description: d.Debate.TopicDescriptionSnapshot},
		UserStance:      ai.Stance(d.Debate.UserStance),
		Custom:          d.Debate.Custom(),
	})
	if genErr == nil {
		genErr = ai.ValidateReply(result.Content)
	}
	if ctx.Err() != nil {
		genErr = generationContextError(genErr, result, ctx.Err())
	}
	if genErr != nil {
		code, status, _, _ := classifyFailure(ctx, genErr)
		cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		_ = store.FailOpening(cleanup, uid, d.Debate)
		stop()
		return DebateDTO{}, 0, &Failure{Code: codeForHTTP(code), Status: status, Cause: genErr}
	}
	model := result.Metadata.Model
	if model == "" {
		model = "fake"
	}
	completed, err := store.CompleteOpening(ctx, uid, d.Debate, result.Content, model)
	if err != nil {
		return DebateDTO{}, 0, err
	}
	return completed.DTO(), 201, nil
}
