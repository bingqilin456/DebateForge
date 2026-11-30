import { GENERATION_TIMEOUT_MS, isRecord, type ApiClient } from './client'

const path = '/api/v1/dojo'

export interface DojoQuestion {
  id: string
  quote: string
  options: string[]
  source: 'builtin' | 'history' | 'ai'
  prompt?: string
  topic_title?: string
  round_no?: number
}

export interface DojoFeedback {
  question_id: string
  choice: number
  correct: number
  explanation: string
  rewarded: boolean
  elo_delta: 0 | 5
  /** 是否为该题第一次作答；复习/重练固定为 false。 */
  first_attempt?: boolean
}

export interface DojoRecord {
  question: DojoQuestion
  feedback: DojoFeedback
  rewarded?: boolean
  correct_once?: boolean
  answered_at?: string
  elo_after?: number
}

export interface DojoState {
  questions: DojoQuestion[]
  feedback: DojoFeedback[]
  /** 仅包含已作答的题（内置 + 历史对局），未做题不会出现。 */
  records?: DojoRecord[]
}

interface DojoHistoryResult {
  question?: DojoQuestion
  feedback?: DojoFeedback
  notice?: string
}

interface DojoTechnique {
  title?: string
  guide?: string
  quote?: string
  reason?: string
  source?: 'history' | 'ai'
  notice?: string
}

function isChoice(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 4
}

function isQuestion(value: unknown): value is DojoQuestion {
  return isRecord(value) && typeof value.id === 'string' && typeof value.quote === 'string'
    && Array.isArray(value.options) && value.options.length === 4 && value.options.every(option => typeof option === 'string')
    && (value.source === 'builtin' || value.source === 'history' || value.source === 'ai')
    && (value.prompt === undefined || typeof value.prompt === 'string')
    && (value.topic_title === undefined || typeof value.topic_title === 'string')
    && (value.round_no === undefined || (typeof value.round_no === 'number' && Number.isInteger(value.round_no) && value.round_no > 0))
}

function isFeedback(value: unknown): value is DojoFeedback {
  return isRecord(value) && typeof value.question_id === 'string' && isChoice(value.choice) && isChoice(value.correct)
    && typeof value.explanation === 'string' && typeof value.rewarded === 'boolean'
    && (value.elo_delta === 0 || value.elo_delta === 5)
    && (value.first_attempt === undefined || typeof value.first_attempt === 'boolean')
}

function isRecordItem(value: unknown): value is DojoRecord {
  return isRecord(value) && isQuestion(value.question) && isFeedback(value.feedback)
    && (value.question.id === (value.feedback as DojoFeedback).question_id)
    && (value.rewarded === undefined || typeof value.rewarded === 'boolean')
    && (value.correct_once === undefined || typeof value.correct_once === 'boolean')
    && (value.answered_at === undefined || typeof value.answered_at === 'string')
    && (value.elo_after === undefined || typeof value.elo_after === 'number')
}

function isState(value: unknown): value is DojoState {
  return isRecord(value) && Array.isArray(value.questions) && value.questions.every(isQuestion)
    && Array.isArray(value.feedback) && value.feedback.every(isFeedback)
    && (value.records === undefined || (Array.isArray(value.records) && value.records.every(isRecordItem)))
}

function isHistory(value: unknown): value is DojoHistoryResult {
  return isRecord(value) && (value.question === undefined || isQuestion(value.question))
    && (value.feedback === undefined || (isFeedback(value.feedback) && isQuestion(value.question) && value.feedback.question_id === value.question.id))
    && (value.notice === undefined || typeof value.notice === 'string')
}

function isTechnique(value: unknown): value is DojoTechnique {
  return isRecord(value) && (value.notice === undefined || typeof value.notice === 'string')
    && (typeof value.notice === 'string' || (typeof value.title === 'string' && typeof value.guide === 'string'
      && typeof value.quote === 'string' && typeof value.reason === 'string'
      && (value.source === 'history' || value.source === 'ai')))
}

export function createDojoApi(client: ApiClient) {
  return {
    state: () => client.request(path, { expectedStatus: 200, validate: isState }),
    answer: (questionId: string, choice: number) => client.request(path + '/answer', {
      method: 'POST', body: { question_id: questionId, choice }, expectedStatus: 200, validate: isFeedback,
    }),
    history: (excludeIds: string[] = []) => client.request(path + '/history-quiz', {
      method: 'POST', body: { exclude_ids: excludeIds }, expectedStatus: 200, timeoutMs: GENERATION_TIMEOUT_MS, validate: isHistory,
    }),
    techniques: () => client.request(path + '/techniques', {
      method: 'POST', body: {}, expectedStatus: 200, timeoutMs: GENERATION_TIMEOUT_MS, validate: isTechnique,
    }),
  }
}
