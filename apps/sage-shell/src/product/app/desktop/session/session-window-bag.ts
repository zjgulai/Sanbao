const WINDOW_SETTINGS_PREFIX = 'sage-settings-session:'
let observedSessionToggles: Record<string, boolean> = {}
let authoritativeGeneralToggles: Record<string, boolean> = {}
let shortcutSessionCustom: Record<string, string> = {}

const GENERAL_KEY_TO_LABEL: Readonly<Record<string, string>> = {
  qaAutoSkip: '问答面板静默跳过',
  promptSuggestions: '提示建议',
  keepReadingAnchor: '新消息保持在阅读起点',
  showToolCallCount: '显示工具调用次数',
  expandToolCalls: '默认展开工具调用',
  foldReplyProcess: '折叠回复过程',
  notifyPermissionRequest: '权限请求通知',
  notifyWaitingAnswer: '等待回答通知',
  showMenuBarIcon: '显示菜单栏图标',
}

export function hydrateSessionWindowBagFromGeneral(general: object): void {
  for (const [key, val] of Object.entries(general as Record<string, unknown>)) {
    const label = GENERAL_KEY_TO_LABEL[key]
    if (label !== undefined && typeof val === 'boolean') {
      authoritativeGeneralToggles[label] = val
    }
  }
}

export function readSessionWindowBag(): Record<string, unknown> {
  try {
    if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name !== '') {
      const raw = window.name.startsWith(WINDOW_SETTINGS_PREFIX)
        ? window.name.slice(WINDOW_SETTINGS_PREFIX.length)
        : window.name
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    }
  } catch {}
  return {}
}

export function writeSessionWindowBag(patch: Record<string, unknown>): void {
  try {
    if (typeof window !== 'undefined') {
      const prev = readSessionWindowBag()
      window.name = WINDOW_SETTINGS_PREFIX + JSON.stringify({ ...prev, ...patch })
    }
  } catch {}
}

function syncFromWindowName(): void {
  const parsed = readSessionWindowBag() as { observed?: Record<string, boolean>; shortcuts?: Record<string, string> }
  if (parsed.observed && typeof parsed.observed === 'object') observedSessionToggles = { ...parsed.observed, ...observedSessionToggles }
  if (parsed.shortcuts && typeof parsed.shortcuts === 'object') shortcutSessionCustom = { ...parsed.shortcuts, ...shortcutSessionCustom }
}

function flushToWindowName(): void {
  writeSessionWindowBag({ observed: observedSessionToggles, shortcuts: shortcutSessionCustom })
}

export function readPreferredSendShortcut(): 'Enter' | '⌘ Enter' {
  syncFromWindowName()
  const preferred = shortcutSessionCustom['发送任务'] ?? shortcutSessionCustom['发送消息']
  return preferred === '⌘ Enter' ? '⌘ Enter' : 'Enter'
}

export const GENERAL_TOGGLE_DEFAULTS: Readonly<Record<string, boolean>> = {
  '提示建议': true,
  '新消息保持在阅读起点': false,
  '显示工具调用次数': false,
  '默认展开工具调用': false,
  '折叠回复过程': true,
}

export function generalToggleValue(label: string): boolean | null {
  if (!Object.prototype.hasOwnProperty.call(GENERAL_TOGGLE_DEFAULTS, label)) return null
  syncFromWindowName()
  for (const [key, val] of Object.entries(observedSessionToggles)) {
    if (key.startsWith('常规:') && key.endsWith(`:${label}`)) return val
  }
  if (typeof authoritativeGeneralToggles[label] === 'boolean') {
    return authoritativeGeneralToggles[label]!
  }
  return GENERAL_TOGGLE_DEFAULTS[label]!
}

export function readGeneralToggle(label: string, defaultValue = true): boolean {
  syncFromWindowName()
  for (const [key, val] of Object.entries(observedSessionToggles)) {
    if (key.startsWith('常规:') && key.endsWith(`:${label}`)) return val
  }
  if (typeof authoritativeGeneralToggles[label] === 'boolean') {
    return authoritativeGeneralToggles[label]!
  }
  if (Object.prototype.hasOwnProperty.call(GENERAL_TOGGLE_DEFAULTS, label) && arguments.length < 2) {
    return GENERAL_TOGGLE_DEFAULTS[label]!
  }
  return defaultValue
}

export function readLocalJsonMap<T>(kind: 'observed' | 'shortcuts'): Record<string, T> {
  syncFromWindowName()
  return (kind === 'observed' ? { ...observedSessionToggles } : { ...shortcutSessionCustom }) as Record<string, T>
}

export function writeLocalJsonMap<T>(kind: 'observed' | 'shortcuts', map: Readonly<Record<string, T>>): void {
  if (kind === 'observed') {
    observedSessionToggles = { ...(map as Readonly<Record<string, boolean>>) }
  } else {
    shortcutSessionCustom = { ...(map as Readonly<Record<string, string>>) }
  }
  flushToWindowName()
}
