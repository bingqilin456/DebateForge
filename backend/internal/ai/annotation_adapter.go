package ai

import (
	"context"
	"errors"
	"log/slog"
)

// GenerateAnnotations 使用与赛前策略同一条结构化生成链路，并保留费用账本所需的用量。
//
// annotation-v2 起，模型只返回片段编号；这里与 Fake 共用 BuildAnnotationInput 的目录
// 和 buildAnnotationResult 的解析收尾，保证两条链路对同一份回复给出相同分类。
func (a *OpenAIAdapter) GenerateAnnotations(ctx context.Context, req AnnotationRequest) (AnnotationResult, error) {
	input, err := BuildAnnotationInput(req)
	if err != nil {
		return AnnotationResult{}, err
	}
	if err = a.config.Window.ValidateSummaryPrompt(input.Prompt); err != nil {
		return AnnotationResult{}, err
	}
	reply, err := a.generateStructuredReplyWithMaxTokens(ctx, input.Prompt, 1536)
	if err != nil {
		a.logAnnotationCall(ctx, reply.Metadata, err, reply.Usage)
		return AnnotationResult{}, err
	}
	result, err := buildAnnotationResult(reply.Content, input)
	result.Usage = reply.Usage
	result.Metadata = reply.Metadata
	if err == nil {
		a.logAnnotationCall(ctx, reply.Metadata, nil, reply.Usage)
		return result, nil
	}
	// 全无效与“结构整批非法”要分开：前者保留可区分的内部错误，后者统一包装。
	if errors.Is(err, ErrAnnotationAllRejected) {
		// Demo 的 settle 会从 *Error 读取用量并按真实 token 结算；
		// 全拒绝同样花掉了一次真实请求，必须把实际用量挂在错误对象上。
		if controlled, ok := err.(*Error); ok {
			controlled.Usage = reply.Usage
			controlled.Metadata = reply.Metadata
		}
		a.logAnnotationCall(ctx, reply.Metadata, err, reply.Usage)
		return result, err
	}
	slog.Default().Warn("批注输出结构无效",
		"top_keys", jsonObjectKeys(reply.Content),
		"content_len", len([]rune(reply.Content)),
		"fragments", len(input.Catalog.Fragments),
		"err", err.Error(),
	)
	a.logAnnotationCall(ctx, reply.Metadata, err, reply.Usage)
	return result, (&Error{
		Code:     CodeModelError,
		Message:  "批注结构无效",
		Usage:    reply.Usage,
		Metadata: reply.Metadata,
	}).WithCause(err)
}

// logAnnotationCall 只记录白名单字段：不含批注正文、原句或供应商原始错误。
func (a *OpenAIAdapter) logAnnotationCall(ctx context.Context, metadata Metadata, err error, usage Usage) {
	code := "ok"
	if err != nil {
		var controlled *Error
		if errors.As(err, &controlled) {
			code = string(controlled.Code)
		} else {
			code = string(CodeProviderError)
		}
	}
	attrs := []slog.Attr{
		slog.String("error_code", code),
		slog.String("model", a.config.Model),
		slog.String("prompt_version", AnnotationPromptVersion),
		slog.Int64("latency_ms", metadata.LatencyMS),
	}
	if metadata.FinishReason != "" {
		attrs = append(attrs, slog.String("finish_reason", metadata.FinishReason))
	}
	attrs = append(attrs, tokenCountAttrs(usage)...)
	a.logger.LogAttrs(ctx, slog.LevelInfo, "模型批注调用", attrs...)
}
