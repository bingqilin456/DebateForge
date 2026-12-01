package ai

import (
	"context"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// EstimateTokens 返回文本提示 token 的保守上界：直接按 UTF-8 字节数计。
// 供应商 tokenizer 不会把一个 token 拆成多个 byte 之外更差的情形，但对随机
// ASCII 与罕见四字节字符，byte/3 之类的换算可能低估，因此不做比例压缩。
func EstimateTokens(text string) int {
	if text == "" {
		return 0
	}
	return len(text)
}

// EstimatePromptTokens 累加所有消息的保守估算，并计入每条消息的固定开销。
func EstimatePromptTokens(prompt Prompt) int {
	total := 0
	for _, message := range prompt.Messages {
		total += EstimateTokens(message.Content) + messageOverheadTokens
	}
	return total
}

const messageOverheadTokens = 8

// WorstCaseTurnPromptTokens 用真实最坏输入构造 Prompt 再估算，避免手写常量低估。
// 轮数上限由赛制决定，因此取所有已知赛制中最坏的一个（四轮）：
// 三轮完整历史加本轮发言，全部取上限长度，正文用 4 字节字符堆满 2000 码点。
// 用四轮建模可覆盖 quick_3，因为 quick_3 的历史更短，其 Prompt 必然是四轮的子集。
//
// 同时必须覆盖私有自定义辩题（V2-03）：题目与背景以 JSON 数据段挂在第一条
// user 消息前，JSON 转义会把控制字符放大到 6 字节/码点，因此单独按同一方法
// 构造一次并取两者较大值，避免用预设结构的上界掩盖自定义结构。
func WorstCaseTurnPromptTokens() int {
	worst := strings.Repeat("𠮷", MaxUserContentCodepoints)
	rounds := MaxRounds()
	completed := make([]CompletedTurn, 0, rounds-1)
	for round := 1; round < rounds; round++ {
		completed = append(completed, CompletedTurn{RoundNo: round, UserContent: worst, AssistantContent: worst})
	}
	req := Request{
		Mode: ModeStandard4,
		Topic: Topic{
			Title:       strings.Repeat("𠮷", MaxTopicTitleCodepoints),
			Description: strings.Repeat("𠮷", MaxTopicDescriptionCodepoints),
		},
		UserStance:     StancePro,
		RoundNo:        rounds,
		UserContent:    worst,
		CompletedTurns: completed,
	}
	prompt, err := BuildPrompt(req)
	if err != nil {
		// 最坏输入必须始终是合法请求；失败说明上限常量或校验被改坏。
		panic("最坏输入无法构建 Prompt: " + err.Error())
	}
	return EstimatePromptTokens(prompt)
}

// WorstCaseCustomTurnPromptTokens 是自定义辩题结构的最坏输入估算。
// 背景取 1000 码点的 U+0001：JSON 转义后每个码点占 6 字节，是转义放大的极端值；
// 标题取 200 码点的同一字符。历史与当前发言仍按 2000 码点 4 字节字符堆满。
func WorstCaseCustomTurnPromptTokens() int {
	worst := strings.Repeat("𠮷", MaxUserContentCodepoints)
	rounds := MaxRounds()
	completed := make([]CompletedTurn, 0, rounds-1)
	for round := 1; round < rounds; round++ {
		completed = append(completed, CompletedTurn{RoundNo: round, UserContent: worst, AssistantContent: worst})
	}
	req := Request{
		Mode: ModeStandard4,
		Topic: Topic{
			Title:       strings.Repeat("\x01", MaxCustomTopicTitleCodepoints),
			Description: strings.Repeat("\x01", MaxCustomTopicBackgroundCodepoints),
		},
		UserStance:     StancePro,
		RoundNo:        rounds,
		UserContent:    worst,
		CompletedTurns: completed,
		Custom:         true,
	}
	prompt, err := BuildPrompt(req)
	if err != nil {
		panic("自定义最坏输入无法构建 Prompt: " + err.Error())
	}
	return EstimatePromptTokens(prompt)
}

// MaxRounds 返回所有已知赛制中最大的轮数上限，用于按最坏情况估算预算。
func MaxRounds() int {
	max := 0
	for _, rounds := range roundsByMode {
		if rounds > max {
			max = rounds
		}
	}
	return max
}

// WorstCaseSummaryPromptTokens 估算总结输入的最坏规模：总结需要
// 最坏赛制下全部轮次的正式消息（每轮一 user 一 assistant），加辩题快照与总结指令。
//
// 自定义辩题的题目以 JSON 数据段挂在第一条 user 消息上，控制字符转义后
// 每个码点会放大到 6 字节。这里同时按预设与自定义两种结构真实构建最坏 Prompt，
// 再与算术上界取较大值，避免用预设口径掩盖转义放大。
func WorstCaseSummaryPromptTokens() int {
	best := worstCaseSummaryArithmetic()
	for _, custom := range []bool{false, true} {
		if built := worstCaseSummaryPromptTokens(custom); built > best {
			best = built
		}
	}
	return best
}

// worstCaseSummaryArithmetic 是保持既有口径的算术上界：
// 每轮两条 2000 码点正文、辩题快照与 2 KiB 指令段落。
func worstCaseSummaryArithmetic() int {
	worst := strings.Repeat("𠮷", MaxUserContentCodepoints)
	conversation := 2 * MaxRounds() * EstimateTokens(worst)
	snapshot := EstimateTokens(strings.Repeat("𠮷", MaxTopicTitleCodepoints)) +
		EstimateTokens(strings.Repeat("𠮷", MaxTopicDescriptionCodepoints))
	// 总结指令段落按 2 KiB 上界计入，避免依赖具体措辞。
	instructions := 2048
	return conversation + snapshot + instructions + messageOverheadTokens*(2*MaxRounds()+2)
}

// worstCaseSummaryPromptTokens 按指定结构真实构建最坏总结 Prompt 并估算。
// custom 为真时标题与背景取 0x01：json.Marshal 会把它转义成 6 字节的 \u0001，
// 这是转义放大的极端值。
func worstCaseSummaryPromptTokens(custom bool) int {
	worst := strings.Repeat("𠮷", MaxUserContentCodepoints)
	turns := make([]CompletedTurn, 0, MaxRounds())
	for round := 1; round <= MaxRounds(); round++ {
		turns = append(turns, CompletedTurn{RoundNo: round, UserContent: worst, AssistantContent: worst})
	}
	topic := Topic{
		Title:       strings.Repeat("𠮷", MaxTopicTitleCodepoints),
		Description: strings.Repeat("𠮷", MaxTopicDescriptionCodepoints),
	}
	if custom {
		topic = Topic{
			Title:       strings.Repeat("\x01", MaxCustomTopicTitleCodepoints),
			Description: strings.Repeat("\x01", MaxCustomTopicBackgroundCodepoints),
		}
	}
	prompt, err := BuildSummaryPrompt(SummaryRequest{
		Mode:       ModeStandard4,
		Topic:      topic,
		UserStance: StancePro,
		Turns:      turns,
		Custom:     custom,
	})
	if err != nil {
		panic("最坏总结输入无法构建 Prompt: " + err.Error())
	}
	return EstimatePromptTokens(prompt)
}

// WorstCaseTurnPromptBound 返回对辩 Prompt 的启动期保守上界：
// 预设结构与自定义结构各算一次真实最坏输入，取较大值。
// 启动时用它做窗口预检，新增结构不能悄悄突破既有上界。
func WorstCaseTurnPromptBound() int {
	preset := WorstCaseTurnPromptTokens()
	custom := WorstCaseCustomTurnPromptTokens()
	if custom > preset {
		return custom
	}
	return preset
}

// WindowLimits 必须由调用方显式配置，未核实的能力不得被默认值掩盖。
// ContextTokens 覆盖输入窗口；MaxOutputTokens 是实际发到传输层的输出上限；
// 两个 Summary* 字段为 T10 的总结提示与总结输出预留空间，本轮不实现总结业务。
type WindowLimits struct {
	ContextTokens              int
	MaxOutputTokens            int
	SummaryPromptReserveTokens int
	SummaryOutputReserveTokens int
}

// Validate 检查显式配置的能力值是否自洽，并确认窗口能覆盖完整三轮加未来总结预留。
// 全程使用 int64 累加，遇到荒谬的能力值直接拒绝，避免整数溢出掩盖窗口不足。
func (w WindowLimits) Validate() error {
	if w.ContextTokens <= 0 {
		return invalidInput("必须显式配置模型上下文窗口 token 数")
	}
	if w.MaxOutputTokens <= 0 {
		return invalidInput("必须显式配置模型输出上限 token 数")
	}
	if w.SummaryPromptReserveTokens <= 0 || w.SummaryOutputReserveTokens <= 0 {
		return invalidInput("必须显式配置未来总结的输入与输出预留")
	}
	// 能力值本身不得超出合理量级，否则后续累加会失真。
	const maxReasonableTokens = 10_000_000
	for name, value := range map[string]int{
		"上下文窗口":  w.ContextTokens,
		"输出上限":   w.MaxOutputTokens,
		"总结输入预留": w.SummaryPromptReserveTokens,
		"总结输出预留": w.SummaryOutputReserveTokens,
	} {
		if value > maxReasonableTokens {
			return invalidInput(name + " token 数超出合理量级")
		}
	}
	if w.MaxOutputTokens >= w.ContextTokens {
		return invalidInput("输出上限必须小于上下文窗口")
	}
	// 未来总结的空间取“调用方显式预留”与“本包最坏估算”的较大者，
	// 避免重复累加导致窗口被不必要地放大。
	summaryPrompt := int64(w.SummaryPromptReserveTokens)
	if worstSummary := int64(WorstCaseSummaryPromptTokens()); worstSummary > summaryPrompt {
		summaryPrompt = worstSummary
	}
	required := summaryPrompt +
		int64(WorstCaseTurnPromptBound()) +
		int64(w.MaxOutputTokens) +
		int64(w.SummaryOutputReserveTokens)
	if int64(w.ContextTokens) < required {
		return windowExceeded("上下文窗口不足以覆盖完整三轮历史与后续总结输入输出预留")
	}
	return nil
}

// ValidatePrompt 在调用模型前预检：输入估算加上本次输出上限与未来总结预留必须落在窗口内。
func (w WindowLimits) ValidatePrompt(prompt Prompt) error {
	if err := w.Validate(); err != nil {
		return err
	}
	needed := EstimatePromptTokens(prompt) + w.MaxOutputTokens +
		w.SummaryPromptReserveTokens + w.SummaryOutputReserveTokens
	if needed > w.ContextTokens {
		return windowExceeded("上下文窗口不足以覆盖本轮输入、输出与总结预留")
	}
	return nil
}

// NewRequestBudgetContext 为单个生成请求创建 60 秒总预算，并保留更短的父期限。
// 这是纯 Context 辅助：端到端 HTTP 预算仍须由 T05 在请求入口创建并验证。
func NewRequestBudgetContext(parent context.Context) (context.Context, context.CancelFunc) {
	if parent == nil {
		parent = context.Background()
	}
	if deadline, ok := parent.Deadline(); ok {
		if timeUntilDeadline(deadline) <= DefaultRequestBudget {
			return parent, func() {}
		}
	}
	return context.WithTimeout(parent, DefaultRequestBudget)
}

// newModelCallContext 为单次模型调用施加 45 秒上限，同时尊重更短的父期限与取消。
func newModelCallContext(parent context.Context) (context.Context, context.CancelFunc) {
	if parent == nil {
		parent = context.Background()
	}
	if deadline, ok := parent.Deadline(); ok {
		if timeUntilDeadline(deadline) <= DefaultModelTimeout {
			return parent, func() {}
		}
	}
	return context.WithTimeout(parent, DefaultModelTimeout)
}

// Fake 是与真实适配器共用 Generator 接口的可记录实现：深拷贝记录、并发隔离、
// 可按脚本返回失败，用于 T05 等上层测试。
type Fake struct {
	mu             sync.Mutex
	steps          []FakeStep
	index          int
	records        []FakeRecord
	summaryRecords []FakeSummaryRecord
	// 批注是独立能力：记录、脚本化失败与失败次数都与轮次/总结/策略互不影响。
	annotationRecords  []FakeAnnotationRecord
	annotationErr      error
	annotationFailLeft int
	// 复盘同样是独立能力：记录、脚本化失败与失败次数与其它能力互不影响。
	reviewRecords  []FakeReviewRecord
	reviewErr      error
	reviewFailLeft int
	// reviewScripts 按顺序提供脚本化回复；耗尽后回落到确定性样例。
	reviewScripts []string
}

// FakeStep 是一次预设的调用结果；Err 非 nil 时返回该错误。
// StreamChunks 与 StreamDelays 只影响 Stream：前者是可控增量分块，
// 后者与分块一一对应，用于模拟供应商延迟；缺省按顺序尽快发出。
// 两者都缺省时，Stream 使用与 Generate 相同的确定性回声分块。
// StreamFailAfter 仅当 Err 非 nil 时生效：>0 表示先发出该数量的分块再报错，
// 用于模拟供应商中途断开；0 表示发出全部分块后报错。
type FakeStep struct {
	Result          Result
	Err             error
	StreamChunks    []string
	StreamDelays    []time.Duration
	StreamFailAfter int
}

// FakeRecord 是可观察的调用记录，供测试断言服务端构建的真实消息。
type FakeRecord struct {
	Request Request
	Prompt  Prompt
}

// NewFake 创建 Fake；步骤按顺序消费，耗尽后使用确定性回声结果。
func NewFake(steps ...FakeStep) *Fake {
	return &Fake{steps: steps}
}

// Generate 实现 Generator，先跑同一套校验与 Prompt 构建，再记录并返回。
func (f *Fake) Generate(ctx context.Context, req Request) (Result, error) {
	if ctx != nil {
		select {
		case <-ctx.Done():
			return Result{}, &Error{Code: CodeModelCanceled, Message: "生成请求已取消", cause: ctx.Err()}
		default:
		}
	}
	prompt, err := BuildPrompt(req)
	if err != nil {
		return Result{}, err
	}

	f.mu.Lock()
	defer f.mu.Unlock()
	f.records = append(f.records, FakeRecord{Request: cloneRequest(req), Prompt: clonePrompt(prompt)})
	if req.Opening {
		content := FakeOpeningReply(req)
		if err := ValidateReply(content); err != nil {
			return Result{}, err
		}
		return Result{
			Content:  content,
			Metadata: Metadata{Model: "fake", PromptVersion: prompt.Version, FinishReason: "stop"},
		}, nil
	}

	step := FakeStep{}
	hasStep := false
	if f.index < len(f.steps) {
		step = f.steps[f.index]
		hasStep = true
		f.index++
	}
	if hasStep {
		if step.Err != nil {
			return Result{}, step.Err
		}
		// 脚本结果必须同样通过回复校验：空回复或超长回复不能被静默换成回声。
		result := step.Result
		if err := ValidateReply(result.Content); err != nil {
			return Result{}, err
		}
		if result.Metadata.PromptVersion == "" {
			// 版本取自本次实际外发的 Prompt，自定义结构与预设结构不能混用标识。
			result.Metadata.PromptVersion = prompt.Version
		}
		return result, nil
	}
	// 未配置脚本时用确定性回声，便于并发隔离断言；用量保持未知。
	// Prompt 版本取实际构建结果，训练赛与 V1 的版本标识不同。
	version := prompt.Version
	if version == "" {
		version = PromptVersion
	}
	return Result{
		Content:  defaultFakeReply(fakeReplySource(req)),
		Metadata: Metadata{PromptVersion: version, FinishReason: "stop"},
	}, nil
}

// fakeReplySource 为确定性回声选取来源文本：训练赛取当前步骤的阶段说明、
// V1 取用户本轮原文。它只影响 Fake 的回声内容，不改变任何真实生成语义。
func fakeReplySource(req Request) string {
	if req.Training != nil {
		return "训练赛" + req.Training.Stage.label() + "阶段回应"
	}
	return req.UserContent
}

// defaultFakeReply 生成默认回声，且必须与真实回复遵守同一长度上限：
// 用户发言已达 2000 码点时，回声不能再追加前缀，否则会超出 2000 码点上限。
func defaultFakeReply(userContent string) string {
	const prefix = "回声:"
	if utf8.RuneCountInString(prefix+userContent) <= MaxUserContentCodepoints {
		return prefix + userContent
	}
	return userContent
}

// Stream 实现可选的 StreamGenerator：增量按脚本分块发出，可插入延迟或故障，
// 复用与 Generate 相同的校验、记录与回复校验，不整流缓冲后伪造 delta。
// disabled 等不实现该接口的生成器必须由上层显式 fail closed，不能退回普通生成。
func (f *Fake) Stream(ctx context.Context, req Request, emit func(text string) error) (Result, error) {
	if emit == nil {
		return Result{}, invalidInput("流式生成必须提供增量回调")
	}
	if ctx != nil {
		select {
		case <-ctx.Done():
			return Result{}, &Error{Code: CodeModelCanceled, Message: "生成请求已取消", cause: ctx.Err()}
		default:
		}
	}
	prompt, err := BuildPrompt(req)
	if err != nil {
		return Result{}, err
	}

	f.mu.Lock()
	f.records = append(f.records, FakeRecord{Request: cloneRequest(req), Prompt: clonePrompt(prompt)})
	step := FakeStep{}
	hasStep := false
	if f.index < len(f.steps) {
		step = f.steps[f.index]
		hasStep = true
		f.index++
	}
	f.mu.Unlock()

	// 脚本分块优先；没有脚本分块时把脚本回复切成多块，保证确实是增量。
	// 只有完全未脚本化时才回退到确定性回声——脚本化的空回复必须像 Generate
	// 一样受控失败，不能被静默替换成回声。
	chunks := step.StreamChunks
	if !hasStep || len(chunks) == 0 {
		chunks = splitIntoRunes(step.Result.Content)
	}
	if len(chunks) == 0 && !hasStep {
		chunks = splitIntoRunes(defaultFakeReply(fakeReplySource(req)))
	}
	for index, chunk := range chunks {
		if contextErr := stoppedStreamError(ctx); contextErr != nil {
			return Result{}, contextErr
		}
		if hasStep && step.Err != nil && step.StreamFailAfter > 0 && index >= step.StreamFailAfter {
			return Result{}, step.Err
		}
		if index < len(step.StreamDelays) && step.StreamDelays[index] > 0 {
			timer := time.NewTimer(step.StreamDelays[index])
			select {
			case <-ctx.Done():
				timer.Stop()
				return Result{}, &Error{Code: CodeModelCanceled, Message: "生成请求已取消", cause: ctx.Err()}
			case <-timer.C:
			}
		}
		if chunk == "" {
			continue
		}
		if err := emit(chunk); err != nil {
			return Result{}, (&Error{Code: CodeModelCanceled, Message: "生成请求已取消"}).WithCause(err)
		}
		if contextErr := stoppedStreamError(ctx); contextErr != nil {
			return Result{}, contextErr
		}
	}
	// 故障步骤在已发出的增量之后终止，模拟供应商中途断开；上层必须丢弃临时片段。
	if hasStep && step.Err != nil {
		return Result{}, step.Err
	}

	content := step.Result.Content
	if len(step.StreamChunks) > 0 {
		content = strings.Join(step.StreamChunks, "")
	}
	if !hasStep {
		content = strings.Join(chunks, "")
	}
	if err := ValidateReply(content); err != nil {
		return Result{}, err
	}
	result := step.Result
	result.Content = content
	if result.Metadata.PromptVersion == "" {
		// 与 Generate 一致：流式也取本次实际外发的 Prompt 版本。
		result.Metadata.PromptVersion = prompt.Version
	}
	if result.Metadata.FinishReason == "" {
		result.Metadata.FinishReason = "stop"
	}
	return result, nil
}

// splitIntoRunes 按码点数切分，避免把多字节字符拆坏。
// 块大小自适应：长回复按 4 码点切；短回复也至少切成两块，
// 保证确实产生多个真实增量，而不是一块“流式”。
func splitIntoRunes(content string) []string {
	if content == "" {
		return nil
	}
	runes := []rune(content)
	chunkRunes := 4
	if len(runes)/2 < chunkRunes {
		chunkRunes = len(runes) / 2
	}
	if chunkRunes < 1 {
		chunkRunes = 1
	}
	chunks := make([]string, 0, (len(runes)+chunkRunes-1)/chunkRunes)
	for start := 0; start < len(runes); start += chunkRunes {
		end := start + chunkRunes
		if end > len(runes) {
			end = len(runes)
		}
		chunks = append(chunks, string(runes[start:end]))
	}
	return chunks
}

func stoppedStreamError(ctx context.Context) error {
	if ctx == nil {
		return nil
	}
	if err := ctx.Err(); err != nil {
		return &Error{Code: CodeModelCanceled, Message: "生成请求已取消", cause: err}
	}
	return nil
}

// Calls 返回已记录的调用次数。
func (f *Fake) Calls() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.records)
}

// Records 返回深拷贝记录，调用方修改返回值不会污染 Fake 内部状态。
func (f *Fake) Records() []FakeRecord {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]FakeRecord, len(f.records))
	for i, record := range f.records {
		out[i] = FakeRecord{Request: cloneRequest(record.Request), Prompt: clonePrompt(record.Prompt)}
	}
	return out
}

func cloneRequest(req Request) Request {
	clone := req
	if req.CompletedTurns != nil {
		clone.CompletedTurns = make([]CompletedTurn, len(req.CompletedTurns))
		copy(clone.CompletedTurns, req.CompletedTurns)
	}
	if req.Training != nil {
		training := *req.Training
		if req.Training.History != nil {
			training.History = make([]TrainingStep, len(req.Training.History))
			copy(training.History, req.Training.History)
		}
		clone.Training = &training
	}
	return clone
}

func clonePrompt(prompt Prompt) Prompt {
	clone := Prompt{Version: prompt.Version}
	if prompt.Messages != nil {
		clone.Messages = make([]PromptMessage, len(prompt.Messages))
		copy(clone.Messages, prompt.Messages)
	}
	return clone
}

// Compile-time 断言：Fake 必须始终满足业务接口。
var _ Generator = (*Fake)(nil)
