import { GENERATION_POLL_INTERVAL_MS, GENERATION_POLL_BUDGET_MS, USER_CONTENT_MAX_CHARS } from '../shared/limits'
import { computed, ref } from 'vue'
import { ApiError } from '../api/client'
import { hasNonWhitespace, type DebateApi, type DebateDetail, type Turn } from '../api/debate'

export function feedback(error: unknown): string {
  return error instanceof ApiError ? error.message : '操作失败，请稍后手动重试。'
}

// 这些状态在服务端建轮/鉴权之前即明确拒绝，请求没有落库；
// 允许用户原地修改后再次发送，不能进入“结果不明”查询轮询。
const DEFINITE_REJECTIONS = new Set([400, 401, 403, 404, 429])
function isDefiniteRejection(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'http' && DEFINITE_REJECTIONS.has(error.status ?? 0)
}

function rejectionNotice(error: ApiError): string {
  const wait = error.retryAfterSeconds
  if (error.status === 429 && wait !== undefined && !/\d+\s*秒/.test(error.message)) {
    return `${error.message}（约 ${wait} 秒后可重试）`
  }
  return error.message
}

function mergeTurn(turns: Turn[], incoming: Turn): Turn[] {
  const next = turns.filter(turn => turn.round_no !== incoming.round_no)
  next.push(incoming)
  next.sort((a, b) => a.round_no - b.round_no)
  return next
}

// 每次挂载绑定一个已认证用户；卸载后只丢弃旧响应，绝不把旧用户数据带入新面板。
export function createFirstTurnState(api: DebateApi) {
  const detail = ref<DebateDetail | null>(null)
  const busy = ref(false)
  const uncertain = ref(false)
  const draft = ref('')
  const notice = ref('')
  const id = ref<string | null>(null)
  const streamText = ref('')
  const streaming = ref(false)
  const streamRound = ref<number | null>(null)
  let streamController: AbortController | null = null
  let active = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let pollingSince = 0
  let attempt: { roundNo: number; content: string; key: string; stream: boolean; turnId?: string } | null = null
  let sendFailure = ''
  let autoSummaryForId: string | null = null

  const failedTurn = computed<Turn | null>(() => {
    const last = detail.value?.turns.at(-1)
    return last?.status === 'failed' ? last : null
  })
  // 轮数上限来自会话自身的 total_rounds（由服务端按赛制给出），不硬编码 3。
  const totalRounds = computed(() => detail.value?.debate.total_rounds ?? 0)
  const nextRound = computed<number | null>(() => {
    const current = detail.value
    if (!current || current.debate.status !== 'active') return null
    const total = current.debate.total_rounds
    if (current.debate.completed_rounds < 0 || current.debate.completed_rounds >= total) return null
    if (current.turns.length !== current.debate.completed_rounds) return null
    return current.debate.completed_rounds + 1
  })
  const canSend = computed(() => !busy.value && !uncertain.value && nextRound.value !== null)
  const canRetryTurn = computed(() => !busy.value && !uncertain.value
    && detail.value?.debate.status === 'active' && failedTurn.value !== null)
  const canRetrySummary = computed(() => !busy.value && !uncertain.value
    && detail.value?.debate.status === 'completed'
    && detail.value.summary_status.status === 'failed'
    && typeof detail.value.summary_status.attempt_version === 'number')

  function clearStream() { streamText.value = ''; streaming.value = false; streamRound.value = null; streamController = null }
  function cancelStream() { streamController?.abort() }
  function stopPolling() { clearTimeout(timer); timer = undefined }
  function schedulePolling(generatingText: string, timeoutText: string, preservedNotice?: string) {
    if (Date.now() - pollingSince < GENERATION_POLL_BUDGET_MS) {
      notice.value = preservedNotice ? `${preservedNotice} ${generatingText}` : generatingText
      timer = setTimeout(() => { void query() }, GENERATION_POLL_INTERVAL_MS)
    } else {
      notice.value = preservedNotice ? `${preservedNotice} ${timeoutText}` : timeoutText
    }
  }
  function statusNotice(value: DebateDetail): string {
    const lastTurn = value.turns.at(-1)
    if (lastTurn?.status === 'failed') {
      return `第 ${lastTurn.round_no} 轮生成失败，原文已保存（当前版本 v${lastTurn.attempt_version}）。可点击重试本轮。`
    }
    if (value.debate.status === 'completed') {
      if (value.summary_status.status === 'completed') return '辩论与结构化总结均已完成。'
      if (value.summary_status.status === 'failed') {
        return `总结生成失败（当前版本 v${value.summary_status.attempt_version}），辩论内容已完整保存，可手动重试总结。`
      }
      return '辩论已完成，正在准备结构化总结…'
    }
    if (attempt) {
      return `${sendFailure} 尚未查到轮次。可以明确重发相同请求；不会更换原文或请求标识。`
    }
    const done = value.debate.completed_rounds
    if (done >= 1 && done < value.debate.total_rounds) {
      return `已完成 ${done} / ${value.debate.total_rounds} 轮，请继续发送第 ${done + 1} 轮发言。`
    }
    return ''
  }

  function accept(value: DebateDetail, preservedNotice?: string): boolean {
    detail.value = value
    uncertain.value = false
    if (attempt) {
      // 流式恢复按原业务键定位；start 未到达也能查，不能拿另一标签页的同轮当成本请求。
      const found = value.turns.some(turn => turn.round_no === attempt?.roundNo
        && (!attempt.stream || (turn.client_request_id === attempt.key && (!attempt.turnId || turn.id === attempt.turnId))))
      if (found) { draft.value = ''; attempt = null }
      else if (attempt.stream) {
        uncertain.value = true
        schedulePolling('尚未匹配原请求标识，正在查询已保存状态…', '仍未确认原请求结果，请稍后手动查询；不会换键重发。', sendFailure)
        return false
      }
    }
    const lastTurn = value.turns.at(-1)
    if (lastTurn?.status === 'generating') {
      schedulePolling('正在生成回复，正在查询已保存状态…', '回复仍在生成，请稍后点击查询状态。', preservedNotice)
      return false
    }
    if (value.summary_status.status === 'generating') {
      schedulePolling('正在生成总结，正在查询已保存状态…', '总结仍在生成，请稍后点击查询状态。', preservedNotice)
      return false
    }
    const base = statusNotice(value)
    notice.value = preservedNotice ? (base ? `${preservedNotice} ${base}` : preservedNotice) : base
    if (value.debate.status === 'completed' && value.summary_status.status === 'not_started'
      && autoSummaryForId !== value.debate.id && typeof api.requestSummary === 'function') {
      autoSummaryForId = value.debate.id
      return true
    }
    return false
  }

  async function runSummary(options: { retry: boolean; expectedAttemptVersion?: number }) {
    if (!active || busy.value || !id.value || typeof api.requestSummary !== 'function') return
    stopPolling()
    busy.value = true
    notice.value = options.retry ? '正在重试生成总结，请稍候…' : '辩论已完成，正在生成结构化总结…'
    let failureNotice = ''
    let needsQuery = false
    try {
      // 把该会话的赛制轮数传给总结校验器，避免用全局上限接受越界轮号。
      const summaryStatus = await api.requestSummary(id.value, { ...options, totalRounds: totalRounds.value })
      if (active && detail.value) {
        pollingSince = Date.now()
        accept({ ...detail.value, summary_status: summaryStatus })
      }
    } catch (error) {
      if (active) {
        uncertain.value = true
        failureNotice = feedback(error)
        notice.value = failureNotice
        needsQuery = true
      }
    } finally { if (active) busy.value = false }
    if (active && needsQuery) { pollingSince = Date.now(); await query(failureNotice) }
  }

  async function query(preservedNotice?: string) {
    if (!active || busy.value || !id.value) return
    stopPolling()
    busy.value = true
    let shouldAutoSummary = false
    try {
      const result = await api.detail(id.value)
      if (active) shouldAutoSummary = accept(result, preservedNotice)
    } catch (error) {
      if (active) {
        uncertain.value = true
        const prefix = preservedNotice ? `${preservedNotice} ` : ''
        notice.value = `${prefix}${feedback(error)} 请稍后查询状态，避免重复操作。`
      }
    } finally { if (active) busy.value = false }
    if (active && shouldAutoSummary) await runSummary({ retry: false })
  }

  async function open(debateId: string) {
    if (!active || busy.value) return
    cancelStream(); clearStream(); attempt = null; draft.value = ''
    id.value = debateId
    autoSummaryForId = null
    uncertain.value = true
    pollingSince = Date.now()
    await query()
  }

  async function refresh() {
    if (busy.value) return
    pollingSince = Date.now()
    await query()
  }

  async function submit(content: string) {
    if (!active || !canSend.value || !id.value || nextRound.value === null) return
    const roundNo = nextRound.value
    const effective = attempt?.roundNo === roundNo ? attempt.content : content
    if (!hasNonWhitespace(effective) || [...effective].length > USER_CONTENT_MAX_CHARS) {
      notice.value = `请输入 1–${USER_CONTENT_MAX_CHARS} 个 Unicode 字符，不能全为空白。`
      return
    }
    if (!attempt || attempt.roundNo !== roundNo) {
      attempt = { roundNo, content: effective, key: crypto.randomUUID(), stream: typeof api.stream === 'function' }
    }
    const request = attempt
    const debateId = id.value
    const current = () => active && id.value === debateId
    draft.value = request.content
    stopPolling()
    busy.value = true
    notice.value = '正在生成回复，请稍候…'
    sendFailure = ''
    let needsQuery = false
    let shouldAutoSummary = false
    try {
      let result: { turn: Turn; completed_rounds: number } | null = null
      if (typeof api.stream === 'function') {
        const controller = new AbortController()
        streamController = controller
        streaming.value = true; streamRound.value = roundNo; streamText.value = ''
        const streamed = await api.stream(debateId, request.content, request.key, roundNo, totalRounds.value, event => {
          if (!current() || streamController !== controller || controller.signal.aborted || attempt?.key !== request.key) return
          if (event.type === 'start') request.turnId = event.turn_id
          else streamText.value += event.text
        }, controller.signal)
        if (current()) {
          if (streamed.kind === 'pending' || streamed.data.completed_rounds !== roundNo) {
            // 202 或已完成旧轮重放的更新快照，都先 GET 补全；不从片段/本地推测正式状态。
            uncertain.value = true; needsQuery = true
          } else result = streamed.data
        }
      } else {
        // 保留原 JSON 适配器兼容；生产 createDebateApi 已提供 stream，不在流失败后回退 POST。
        result = await api.send(debateId, request.content, request.key, roundNo, totalRounds.value)
      }
      if (current() && detail.value && result) {
        pollingSince = Date.now()
        const completedRounds = result.completed_rounds
        const status = completedRounds >= detail.value.debate.total_rounds ? 'completed' : detail.value.debate.status
        shouldAutoSummary = accept({
          ...detail.value,
          debate: { ...detail.value.debate, completed_rounds: completedRounds, status },
          turns: mergeTurn(detail.value.turns, result.turn),
        })
      }
    } catch (error) {
      if (current()) {
        if (isDefiniteRejection(error)) {
          // 明确拒绝：清理本次 attempt 与 draft 锁（保留输入框文字），绝不查询或锁死输入。
          attempt = null
          draft.value = ''
          uncertain.value = false
          sendFailure = ''
          notice.value = rejectionNotice(error as ApiError)
        } else {
          uncertain.value = true; sendFailure = feedback(error); notice.value = sendFailure
          // 网络异常、超时、5xx 与断线无 done 均只能先 GET 已保存状态。
          needsQuery = true
        }
      }
    } finally {
      if (current()) { busy.value = false; clearStream() }
    }
    if (current() && needsQuery) { pollingSince = Date.now(); await query() }
    else if (current() && shouldAutoSummary) await runSummary({ retry: false })
  }

  async function retryTurn() {
    const target = failedTurn.value
    if (!active || !canRetryTurn.value || !id.value || !target || typeof api.retryTurn !== 'function') return
    const expectedAttemptVersion = target.attempt_version
    stopPolling()
    busy.value = true
    notice.value = `正在重试第 ${target.round_no} 轮（版本 v${expectedAttemptVersion}），请稍候…`
    let failureNotice = ''
    let needsQuery = false
    let shouldAutoSummary = false
    try {
      const result = await api.retryTurn(id.value, target.id, expectedAttemptVersion, totalRounds.value)
      if (active && detail.value) {
        pollingSince = Date.now()
        const completedRounds = result.completed_rounds
        const status = completedRounds >= detail.value.debate.total_rounds ? 'completed' : detail.value.debate.status
        shouldAutoSummary = accept({
          ...detail.value,
          debate: { ...detail.value.debate, completed_rounds: completedRounds, status },
          turns: mergeTurn(detail.value.turns, result.turn),
        })
      }
    } catch (error) {
      // 收到 409 attempt_version_conflict 或其它失败后，只重新查询并展示最新状态，严禁自动替换版本号重发。
      if (active) {
        uncertain.value = true
        failureNotice = feedback(error)
        notice.value = failureNotice
        needsQuery = true
      }
    } finally { if (active) busy.value = false }
    if (active && needsQuery) { pollingSince = Date.now(); await query(failureNotice) }
    else if (active && shouldAutoSummary) await runSummary({ retry: false })
  }

  async function retrySummary() {
    const summaryStatus = detail.value?.summary_status
    if (!active || !canRetrySummary.value || !id.value || summaryStatus?.status !== 'failed') return
    await runSummary({ retry: true, expectedAttemptVersion: summaryStatus.attempt_version })
  }

  async function requestSummary() {
    if (!active || busy.value || uncertain.value || !id.value) return
    if (detail.value?.debate.status !== 'completed' || detail.value.summary_status.status !== 'not_started') return
    autoSummaryForId = detail.value.debate.id
    await runSummary({ retry: false })
  }

  function dispose() {
    active = false
    cancelStream(); clearStream()
    stopPolling()
    detail.value = null
    draft.value = ''
    attempt = null
    busy.value = false
  }

  return {
    detail, busy, uncertain, draft, notice, id, streamText, streaming, streamRound, cancelStream,
    nextRound, failedTurn, canSend, canRetryTurn, canRetrySummary,
    open, refresh, submit, retryTurn, retrySummary, requestSummary, dispose,
  }
}
