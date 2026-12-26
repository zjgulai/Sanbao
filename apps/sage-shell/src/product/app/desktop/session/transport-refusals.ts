const COMMON_TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

export function createTransportRefusals(badRequestCode: string): Readonly<Record<number, string>> {
  return { 400: badRequestCode, ...COMMON_TRANSPORT_REFUSALS }
}

export const SESSION_TRANSPORT_REFUSALS: Readonly<Record<number, string>> =
  createTransportRefusals('invalid-session-request')

export const CLARIFICATION_REFUSAL: Readonly<Record<string, string>> = {
  'clarification-paused': '会话已暂停：停止可能已中止该提问——回答不会送达；继续会话后再回答。',
  'clarification-not-pending': '该提问已不在等待中（可能已中止或已被处理）：未提交，不给重试。',
  'clarification-answer-invalid': '回答不完整或不在候选项内：每个问题至少选一项或填自定义（两者同权）。',
}
