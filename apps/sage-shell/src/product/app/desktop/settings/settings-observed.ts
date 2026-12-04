/** R17-A (ADR-0317 之后壳批延续): the observed settings-page structures, reproduced as data.
 *
 * ADR-0474 (Figma 最终版对齐): 常规 / 任务监控 / 语音 / 工作区索引 / 连接 / 已归档 / 审计与账本
 * 七个 Figma 外 pane 已整体下线——含其持久化开关、快捷键编辑、领域账本读数与观察页结构。
 * 会话侧 `readGeneralToggle` 五项显示行为自此固定为内置默认值，已存偏好不再生效。
 *
 * Records for the surviving panes live at docs/research/qoder/batch16-capture.md (QB16-01),
 * batch17-capture.md (QB17-01) and batch20-capture.md (QB20-*); the records were vendored into
 * this repo on 2026-10-21.
 *
 * The structures are read-only reproductions: a row with no Sage machinery renders its observed
 * label and description with an honest 未开放 state — no fabricated values, no action entry.
 * Write paths land in their own named batches (T13 sub-batches).
 */

export interface SettingsObservedRow {
  readonly label: string
  readonly note: string
  /** Default caps shown on the shortcuts page. Absent for rows outside that page. */
  readonly keys?: readonly string[]
  /** The real dispatcher behind this row. Absent means this build has no action to bind. */
  readonly command?: ShortcutCommand
  /** Authoritative active state label when the control reflects a live shipped policy. */
  readonly stateLabel?: string
}

export type ShortcutCommand =
  | 'new-task' | 'search' | 'toggle-left-rail' | 'open-settings' | 'open-shortcuts'
  | 'toggle-orchestration' | 'send-message'

/** VF-2 (ADR-0337 D6): the per-group icon tile. The Qoder live settings give every row a
 *  26×26 tinted tile with a line icon; per-row semantic icons are a content decision still
 *  pending capture, so each group carries one representative icon for its whole block. */
export type SettingsGroupIcon = 'bolt' | 'chat' | 'panel' | 'monitor' | 'grid' | 'settings' | 'file' | 'clock'

export interface SettingsObservedGroup {
  readonly group: string
  readonly icon: SettingsGroupIcon
  readonly rows: readonly SettingsObservedRow[]
}

/** BR-41 / frame 675:2: the billing-accounts shortcut page groups. Rows carry the default
 *  caps; only rows with a real command can be edited into a custom binding. */
export const SHORTCUT_GROUPS: readonly SettingsObservedGroup[] = [
  {
    group: '全局', icon: 'grid',
    rows: [
      { label: '新任务', note: '从当前工作台打开新的 Chat 输入页。', keys: ['⌘', 'N'], command: 'new-task' },
      { label: '搜索', note: '打开全局搜索。', keys: ['⌘', 'K'], command: 'search' },
      { label: '显示 / 隐藏侧栏', note: '切换左侧导航栏的展开状态。', keys: ['⌘', '\\'], command: 'toggle-left-rail' },
      { label: '打开设置', note: '打开设置。', keys: ['⌘', ','], command: 'open-settings' },
      { label: '查看快捷键', note: '打开本页。', keys: ['⌘', '/'], command: 'open-shortcuts' },
    ],
  },
  {
    group: '输入框', icon: 'bolt',
    rows: [
      { label: '发送任务', note: '聊天输入框发送当前任务。', keys: ['Enter'], command: 'send-message' },
      { label: '换行', note: '在输入框内换行。', keys: ['⇧', 'Enter'] },
      { label: '选择专家', note: '在输入框内选择专家。', keys: ['@'] },
      { label: '引用资料', note: '在输入框内引用资料。', keys: ['#'] },
      { label: '选择技能', note: '在输入框内选择技能。', keys: ['/'] },
    ],
  },
  {
    group: '任务', icon: 'file',
    rows: [
      { label: '切换协作流程', note: '在任务页查看或切换协作流程。', keys: ['⌘', '⇧', 'G'], command: 'toggle-orchestration' },
      { label: '从当前消息分叉', note: '从当前会话消息创建分叉。', keys: ['⌘', '⇧', 'F'] },
      { label: '关闭浮层 / 抽屉', note: '关闭当前浮层或抽屉。', keys: ['Esc'] },
    ],
  },
  {
    group: '收件', icon: 'panel',
    rows: [
      { label: '交给专家处理', note: '把收件项交给专家处理。', keys: ['E'] },
      { label: '忽略', note: '忽略当前收件项。', keys: ['#'] },
    ],
  },
]

/** The shortcuts pane and the global key handler both read this table; a row without a command
 * has no dispatcher and must not offer editing as if a save would take effect. */
export function shortcutCommandFor(label: string): ShortcutCommand | undefined {
  for (const group of SHORTCUT_GROUPS) {
    const row = group.rows.find((entry) => entry.label === label)
    if (row !== undefined) return row.command
  }
  return undefined
}

export interface ShortcutActions {
  readonly openSettings: () => void
  readonly openShortcuts: () => void
  readonly newTask: () => void
  readonly search: () => void
  readonly toggleLeftRail: () => void
  readonly toggleOrchestration: () => void
}

/** One matcher for a saved binding. Returns true when the key belongs to the custom table —
 * handled, or stale/unsupported — so it never falls through to a different default shortcut. */
export function handleShortcutKey(
  ev: KeyboardEvent,
  bindings: readonly { readonly command: string, readonly keys: string }[],
  actions: ShortcutActions,
): boolean {
  if (ev.isComposing || ['Meta', 'Control', 'Alt', 'Shift'].includes(ev.key)) return false
  const parts = [...(ev.metaKey ? ['⌘'] : []), ...(ev.ctrlKey ? ['Ctrl'] : []), ...(ev.altKey ? ['Option'] : []), ...(ev.shiftKey ? ['Shift'] : [])]
  const combo = parts.length > 0 ? [...parts, ev.key.length === 1 ? ev.key.toUpperCase() : ev.key].join(' + ') : null
  const matched = combo === null ? undefined : bindings.find((binding) => binding.keys === combo)
  if (matched === undefined) return false
  const command = shortcutCommandFor(matched.command)
  if (command === undefined || command === 'send-message') return true
  ev.preventDefault()
  if (command === 'open-settings') actions.openSettings()
  else if (command === 'open-shortcuts') actions.openShortcuts()
  else if (command === 'new-task') actions.newTask()
  else if (command === 'search') actions.search()
  else if (command === 'toggle-left-rail') actions.toggleLeftRail()
  else if (command === 'toggle-orchestration') actions.toggleOrchestration()
  return true
}

export interface SettingsMissingPageSpec {
  readonly pane: string
  readonly title: string
  readonly note: string
  readonly groups: readonly SettingsObservedGroup[]
}

/** Qoder 0.4.4 其余已观测设置子页（assets/qoder-reference/screenshots/base-20261013/）. */
export const SETTINGS_MISSING_PAGES: readonly SettingsMissingPageSpec[] = [
  {
    pane: 'extensions',
    title: '扩展管理',
    note: '插件、技能与连接器统一在侧栏「扩展」页管理。',
    groups: [
      {
        group: '扩展与连接器', icon: 'grid',
        rows: [
          { label: '已安装扩展', note: '管理本机已安装的插件、技能和连接器。' },
        ],
      },
    ],
  },
  {
    pane: 'security',
    title: '安全',
    note: '控制文件访问范围、工具授权和网页浏览权限。',
    groups: [
      {
        group: '默认安全策略', icon: 'bolt',
        rows: [
          { label: '敏感信息检查', note: '外发或写回文件前自动排查密钥与隐私风险。', stateLabel: '已默认开启' },
          { label: '写操作确认', note: '修改关键文件或执行外部操作前需要你点击确认。', stateLabel: '已默认开启' },
        ],
      },
    ],
  },
]
