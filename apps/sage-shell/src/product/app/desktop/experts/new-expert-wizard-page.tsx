import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { nonEmpty } from '../../../../base/non-empty.js'
import { isRecord } from '../../../../base/record.js'
import { SAGE_SETTINGS_PATH } from '../../../contracts.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { presetSkillHasBody } from '../../../experts/preset-skill-bodies.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { readDesktopMcpServers, type DesktopMcpServer } from '../lifecycle-actions.js'
import { FormField } from '../ui/form-field.js'
import { Button } from '../ui/button.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { PageHeader } from '../ui/page-header.js'

/** 32/32b: reserved key inside existing `uiSession.draftsByMatter` (no browser storage, zero new routes). */
export const WIZARD_DRAFT_STORAGE_KEY = '__sage_new_expert_wizard_draft__'
const MAX_DRAFT_RECORD_KEYS = 16
const MAX_DRAFT_VALUE_CHARS = 8_000
const DEFAULT_SANDBOX_PROMPT = '试写一条「600ml 手冲咖啡壶」的 Amazon.de 德语标题，并标出违禁宣称。'

export function generateExpertDraftFromSentence(prompt: string): Partial<ExpertWizardDraft> {
  const clean = prompt.trim()
  if (!nonEmpty(clean)) return {}
  const isCompliance = /合规|法规|包装法|申诉|法务|认证|税/u.test(clean)
  const isData = /数据|财务|毛利|精算|广告|ACOS|选品/iu.test(clean)
  const name = isCompliance ? '知规' : isData ? '明算' : '新专席'
  const role = isCompliance ? '跨境合规与站点政策顾问' : isData ? '经营数据与利润核算专家' : clean.slice(0, 28)
  const skills = isCompliance ? ['需求分析', '方案设计', '文档撰写'] : isData ? ['数据分析', '任务拆解', '方案设计'] : ['需求分析', '任务拆解', '文档撰写']
  const tools = isCompliance ? ['知识库检索', '工作区文件'] : ['工作区文件', '知识库检索', '代码执行']
  return {
    name,
    role,
    duty: `围绕「${clean.slice(0, 160)}」负责输出可执行判断、核查清单与交付文档；不越权替代人工签署外部合同或资金变更。`,
    style: '先给明确结论与风险等级，再列出核查依据与下一步动作；信息不足时先列出待确认假设。',
    skills,
    tools,
    knowledge: '优先引用当前工作区关联的合规库、商品档案与历史复盘卡片。',
  }
}

/** 新建专家向导（Stitch 2.7 32 / 32b 七步流程、uiSession 草稿断点恢复与第 6 步沙盒测试验证）。
 *
 *  自建专家通过 POST /.sage/experts 作为设备本地目录条目（USR-*）保存，仅作配置记录，
 *  不授予运行时权限。内置目录仍由 `scripts/experts/renderer-assets.mjs` 从
 *  `assets/experts/expert-registry.json` 生成只读条目（固定 3/50/53），不可由向导改写。 */

type StepId = 'identity' | 'duty' | 'tone' | 'knowledge' | 'assembly' | 'sandbox' | 'publish'

const STEPS: readonly { readonly id: StepId, readonly name: string, readonly collects: string }[] = [
  { id: 'identity', name: '身份', collects: '专家名称、岗位名称或一句话生成草稿' },
  { id: 'duty', name: '职责', collects: '岗位 SOP 职责（负责事项与边界）' },
  { id: 'tone', name: '语气', collects: '沟通风格与取舍原则' },
  { id: 'knowledge', name: '知识库', collects: '岗位默认知识库（支持按角色沉淀）' },
  { id: 'assembly', name: '能力组装', collects: '声明取用的扩展能力（已声明 ≠ 已加载）' },
  { id: 'sandbox', name: '测试验证', collects: '发布前测试对话验证（沙盒）' },
  { id: 'publish', name: '发布', collects: '汇总以上内容并发布到本地目录' },
]

export type ExpertWizardDraft = {
  readonly origin: 'blank' | 'copy'
  readonly copyFrom: string
  readonly name: string
  readonly role: string
  readonly duty: string
  readonly style: string
  readonly skills: readonly string[]
  readonly tools: readonly string[]
  readonly knowledge: string
}

const EMPTY_DRAFT: ExpertWizardDraft = {
  origin: 'blank', copyFrom: '', name: '', role: '', duty: '', style: '', skills: [], tools: [], knowledge: '',
}

export interface ExpertDraftSandboxCheck {
  readonly id: 'sop' | 'kb' | 'ext'
  readonly label: string
  readonly ok: boolean
  readonly detail: string
}

export interface ExpertDraftSandboxReport {
  readonly passed: boolean
  readonly checks: readonly ExpertDraftSandboxCheck[]
}

export interface ExpertDraftSandboxContext {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers?: readonly DesktopMcpServer[]
}

export interface ExpertSandboxReply {
  readonly prompt: string
  readonly summary: string
  readonly body: string
  readonly matchedRules: readonly string[]
  readonly report: ExpertDraftSandboxReport
}

/** 32b 确定性本地配置试检：只检查三部分装配边界，不触发模型推理或远端调用。 */
export function evaluateExpertDraftSandbox(
  draft: Pick<ExpertWizardDraft, 'name' | 'role' | 'duty' | 'style' | 'skills' | 'tools' | 'knowledge'>,
  context?: ExpertDraftSandboxContext,
): ExpertDraftSandboxReport {
  const sopOk = nonEmpty(draft.name.trim()) && nonEmpty(draft.role.trim()) && nonEmpty(draft.duty.trim())
  const knowledgeRead = context?.readoutKnowledge?.state === 'read' ? context.readoutKnowledge : null
  const knowledgeText = draft.knowledge.trim()
  const matchedKbCount = knowledgeRead === null || !nonEmpty(knowledgeText)
    ? 0
    : knowledgeRead.bases.filter((base) => knowledgeText.includes(base.name)).length
  const kbContextNote = knowledgeRead === null
    ? ''
    : `（本机当前已接入 ${String(knowledgeRead.bases.length)} 座知识库${matchedKbCount > 0 ? `，匹配 ${String(matchedKbCount)} 座` : ''}）`
  const executableSkills = draft.skills.filter((sk) => presetSkillHasBody(sk)).length
  const needsExternalConnector = draft.tools.includes('外部连接')
  const mountedConnectors = context?.mcpServers === undefined
    ? null
    : context.mcpServers.filter((srv) => srv.state === 'mounted').length
  const extContextNote = context === undefined
    ? ''
    : `；可执行预置正文 ${String(executableSkills)} 项` + (needsExternalConnector && mountedConnectors !== null
      ? (mountedConnectors > 0
        ? `；本机已挂载 ${String(mountedConnectors)} 个外部连接器`
        : '；已声明「外部连接」但当前尚未挂载可用连接器，使用前需先在扩展中配置')
      : '')
  const checks: ExpertDraftSandboxCheck[] = [
    {
      id: 'sop',
      label: '1. 岗位 SOP 职责',
      ok: sopOk,
      detail: sopOk
        ? (!nonEmpty(draft.style.trim()) ? '身份与职责完整，工作风格将使用默认结构化表达。' : `身份与职责完整（风格：${draft.style.trim().slice(0, 32)}）。`)
        : '缺少必填项：专家名称、岗位名称或职责描述。',
    },
    {
      id: 'kb',
      label: '2. 岗位默认知识库（支持按角色沉淀）',
      ok: true,
      detail: !nonEmpty(knowledgeText)
        ? `未指定专属范围，将沿用岗位默认知识库并支持按角色沉淀${kbContextNote}。`
        : `已绑定知识范围（支持按角色沉淀）：${knowledgeText}${kbContextNote}`,
    },
    {
      id: 'ext',
      label: '3. 声明取用的扩展能力（已声明 ≠ 已加载）',
      ok: true,
      detail: `已声明 ${String(draft.skills.length)} 项专业技能与 ${String(draft.tools.length)} 项工具连接意向${extContextNote}（已声明 ≠ 已加载，运行仍受本地策略约束）。`,
    },
  ]
  return { passed: checks.every(item => item.ok), checks }
}

/** 32b 第 6 步沙盒测试：确定性生成结构化试跑回复与规则命中回执（不触发模型推理）。 */
export function runExpertSandboxTest(
  draft: ExpertWizardDraft,
  promptInput: string,
  context?: ExpertDraftSandboxContext,
): ExpertSandboxReply {
  const prompt = nonEmpty(promptInput.trim()) ? promptInput.trim() : DEFAULT_SANDBOX_PROMPT
  const report = evaluateExpertDraftSandbox(draft, context)
  const executableSkills = draft.skills.filter((sk) => presetSkillHasBody(sk))
  const complianceHit = /合规|违禁|医疗|LFGB|EPR|WEEE|包装法|德语|宣称/iu.test(`${prompt} ${draft.duty} ${draft.knowledge}`)
  const writeGuardHit = /写入|发布|删除|上架|资金|合同/u.test(`${prompt} ${draft.duty}`)
  const matchedRules: string[] = [
    report.passed ? 'SOP 身份与职责完整校验命中' : 'SOP 必填项缺口拦截（待补全身份或职责）',
    nonEmpty(draft.knowledge.trim()) ? `默认知识库范围已注入（${draft.knowledge.trim().slice(0, 32)}）` : '沿用岗位默认知识库（支持按角色沉淀）',
    `能力边界声明：已声明技能 ${String(draft.skills.length)} 项 / 预置可执行 ${String(executableSkills.length)} 项（已声明 ≠ 已加载）`,
  ]
  if (complianceHit) matchedRules.push('合规宣称核查规则命中：已拦截未经证实的医疗/绝对化宣称')
  if (writeGuardHit) matchedRules.push('高危审批边界命中：涉及外部写入时需人工二次确认')
  const expertName = nonEmpty(draft.name.trim()) ? draft.name.trim() : '未命名专家'
  const expertRole = nonEmpty(draft.role.trim()) ? draft.role.trim() : '岗位待填写'
  const summary = `沙盒试运行（仅本地确定性校验，未调用外部模型）· 已声明 ${String(draft.skills.length)} 项技能 / 可执行正文 ${String(executableSkills.length)} 项（已声明 ≠ 已加载）`
  const body = complianceHit
    ? `${expertName}（${expertRole}）试答「${prompt}」：已按岗位 SOP 输出结构化建议与核查清单，并拦截违禁医疗/绝对化宣称；涉及线上写入须经人工审批。`
    : `${expertName}（${expertRole}）试答「${prompt}」：已按岗位 SOP 与默认知识库范围组织结论、依据与下一步动作；实际运行仍按需加载扩展能力（已声明 ≠ 已加载）。`
  return { prompt, summary, body, matchedRules, report }
}

const SKILL_OPTIONS = ['需求分析', '任务拆解', '方案设计', '数据分析', '文档撰写'] as const
const TOOL_OPTIONS = ['工作区文件', '知识库检索', '代码执行', '外部连接'] as const

const STEPPER_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 6,
  listStyle: 'none',
  margin: 0,
  padding: 0,
}

const BOUNDARY_BLOCK_STYLE: CSSProperties = {
  borderTop: '1px solid var(--sage-border-tertiary)',
  paddingTop: 12,
  marginTop: 12,
}

function toggle(list: readonly string[], value: string): readonly string[] {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

function parseSavedWizardPayload(raw: string | undefined): { readonly step: number; readonly draft: ExpertWizardDraft; readonly savedAt: string | null } | null {
  if (!nonEmpty(raw)) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || !isRecord(parsed.draft)) return null
    const d = parsed.draft
    const step = typeof parsed.step === 'number' && Number.isInteger(parsed.step)
      ? Math.max(0, Math.min(STEPS.length - 1, parsed.step))
      : 0
    const draft: ExpertWizardDraft = {
      origin: d.origin === 'copy' ? 'copy' : 'blank',
      copyFrom: typeof d.copyFrom === 'string' ? d.copyFrom : '',
      name: typeof d.name === 'string' ? d.name : '',
      role: typeof d.role === 'string' ? d.role : '',
      duty: typeof d.duty === 'string' ? d.duty : '',
      style: typeof d.style === 'string' ? d.style : '',
      skills: Array.isArray(d.skills) ? d.skills.filter((s): s is string => typeof s === 'string') : [],
      tools: Array.isArray(d.tools) ? d.tools.filter((t): t is string => typeof t === 'string') : [],
      knowledge: typeof d.knowledge === 'string' ? d.knowledge : '',
    }
    const savedAt = typeof parsed.savedAt === 'string' ? parsed.savedAt : null
    return { step, draft, savedAt }
  } catch {
    return null
  }
}

function formatSavedTime(iso: string | null): string {
  if (!nonEmpty(iso)) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `（${hh}:${mm}）`
}

function readBootDraftMap(): Record<string, string> {
  try {
    if (typeof document === 'undefined') return {}
    const attr = document.documentElement?.getAttribute('data-sage-ui-session')
    if (!nonEmpty(attr)) return {}
    const parsed: unknown = JSON.parse(attr)
    if (!isRecord(parsed) || !isRecord(parsed.draftsByMatter)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed.draftsByMatter)) {
      if (nonEmpty(k) && typeof v === 'string' && nonEmpty(v)) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

function buildNextDraftsRecord(existing: Record<string, string>, serialized: string | null): Record<string, string> {
  const next: Record<string, string> = { ...existing }
  if (serialized === null || !nonEmpty(serialized)) {
    delete next[WIZARD_DRAFT_STORAGE_KEY]
    return next
  }
  if (!(WIZARD_DRAFT_STORAGE_KEY in next) && Object.keys(next).length >= MAX_DRAFT_RECORD_KEYS) {
    const oldest = Object.keys(next)[0]
    if (oldest !== undefined) delete next[oldest]
  }
  next[WIZARD_DRAFT_STORAGE_KEY] = serialized.length > MAX_DRAFT_VALUE_CHARS ? serialized.slice(0, MAX_DRAFT_VALUE_CHARS) : serialized
  return next
}

function StepFields({
  step,
  draft,
  patch,
  readoutKnowledge,
  sandboxPrompt,
  setSandboxPrompt,
  sandboxReply,
  onRunSandbox,
  onJumpToSandbox,
}: {
  readonly step: StepId
  readonly draft: ExpertWizardDraft
  readonly patch: (next: Partial<ExpertWizardDraft>) => void
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly sandboxPrompt: string
  readonly setSandboxPrompt: (value: string) => void
  readonly sandboxReply: ExpertSandboxReply | null
  readonly onRunSandbox: () => void
  readonly onJumpToSandbox: () => void
}): ReactNode {
  const [oneLinePrompt, setOneLinePrompt] = useState('')
  const knownBases = readoutKnowledge?.state === 'read' ? readoutKnowledge.bases : []

  switch (step) {
    case 'identity':
      return <>
        <FormField label="一句话生成专家草稿" variant="matter">
          <div className="settings-observed-row">
            <input aria-label="一句话描述想创建的专家" placeholder="例如：帮我建一位熟悉德国包装法与欧站申诉的合规专家"
              value={oneLinePrompt} onChange={(e) => setOneLinePrompt(e.currentTarget.value)} />
            <button type="button" className="text-button" aria-label="生成专家草稿"
              disabled={!nonEmpty(oneLinePrompt.trim())}
              onClick={() => patch(generateExpertDraftFromSentence(oneLinePrompt))}>生成草稿</button>
          </div>
        </FormField>
        <div className="sg-traits" role="group" aria-label="起点选择">
          <label className="sg-tag"><input type="radio" name="wizard-origin" checked={draft.origin === 'blank'}
            onChange={() => patch({ origin: 'blank' })} />从空白开始</label>
          <label className="sg-tag"><input type="radio" name="wizard-origin" checked={draft.origin === 'copy'}
            onChange={() => patch({ origin: 'copy' })} />从现有专家复制一份草稿</label>
        </div>
        {draft.origin === 'blank' ? null : <FormField label="复制来源" variant="matter">
          <input aria-label="复制来源专家" placeholder="例如：衡远" value={draft.copyFrom}
            onChange={event => {
              const val = event.currentTarget.value
              const matched = !nonEmpty(val.trim())
                ? undefined
                : EXPERT_REGISTRY.experts.find((expert) => expert.alias === val.trim() || expert.title === val.trim() || expert.id === val.trim())
              if (matched !== undefined) {
                patch({
                  copyFrom: val,
                  ...(!nonEmpty(draft.name.trim()) ? { name: `${matched.alias}（副本）` } : {}),
                  ...(!nonEmpty(draft.role.trim()) ? { role: matched.title } : {}),
                  ...(!nonEmpty(draft.duty.trim()) ? { duty: matched.mission } : {}),
                  ...(!nonEmpty(draft.style.trim()) ? { style: matched.personality } : {}),
                })
              } else {
                patch({ copyFrom: val })
              }
            }} />
        </FormField>}
        <FormField label="专家名称" variant="matter">
          <input aria-label="专家名称" aria-required="true" placeholder="例如：衡远" value={draft.name}
            onChange={event => patch({ name: event.currentTarget.value })} />
        </FormField>
        <FormField label="岗位名称" variant="matter">
          <input aria-label="岗位名称" aria-required="true" placeholder="例如：经营目标与资源统筹" value={draft.role}
            onChange={event => patch({ role: event.currentTarget.value })} />
        </FormField>
      </>
    case 'duty':
      return <>
        <p className="sg-help">1. 岗位 SOP 职责：明确该岗位负责什么、禁止越权做什么。</p>
        <FormField label="职责描述" variant="matter">
          <textarea aria-label="职责描述" aria-required="true" rows={4} placeholder="写清负责什么、不负责什么" value={draft.duty}
            onChange={event => patch({ duty: event.currentTarget.value })} />
        </FormField>
      </>
    case 'tone':
      return <FormField label="沟通风格" variant="matter">
        <textarea aria-label="沟通风格" rows={4} placeholder="例如：先给结论，再给依据；不确定时先说明假设" value={draft.style}
          onChange={event => patch({ style: event.currentTarget.value })} />
      </FormField>
    case 'knowledge':
      return <>
        <p className="sg-help">2. 岗位默认知识库（支持按角色沉淀）：仅在任务默认意图时随专家带入。</p>
        <FormField label="可引用的知识范围" variant="matter">
          <textarea aria-label="知识范围" rows={3} placeholder="例如：德国市场法规库、产品文档、历史交付物" value={draft.knowledge}
            onChange={event => patch({ knowledge: event.currentTarget.value })} />
        </FormField>
        {knownBases.length > 0
          ? <div className="sg-traits" role="group" aria-label="快速选择本机知识库">
            {knownBases.slice(0, 6).map((base) => (
              <button key={base.baseId} type="button" className="sg-tag text-button"
                aria-label={`加入知识库 ${base.name}`}
                onClick={() => {
                  const cur = draft.knowledge.trim()
                  if (cur.includes(base.name)) return
                  patch({ knowledge: nonEmpty(cur) ? `${cur}、${base.name}` : base.name })
                }}>{base.name}</button>
            ))}
          </div>
          : null}
      </>
    case 'assembly':
      return <>
        <p className="sg-help">3. 声明取用的扩展能力（已声明 ≠ 已加载）：此处仅声明范围，实际运行按需加载并受组织权限交集校验。</p>
        <div className="sg-traits" role="group" aria-label="专业技能选择">
          {SKILL_OPTIONS.map(skill => <label key={skill} className="sg-tag">
            <input type="checkbox" checked={draft.skills.includes(skill)}
              onChange={() => patch({ skills: toggle(draft.skills, skill) })} />{skill}
          </label>)}
        </div>
        <div className="sg-traits" role="group" aria-label="工具与连接选择">
          {TOOL_OPTIONS.map(tool => <label key={tool} className="sg-tag">
            <input type="checkbox" checked={draft.tools.includes(tool)}
              onChange={() => patch({ tools: toggle(draft.tools, tool) })} />{tool}
          </label>)}
        </div>
        <p className="new-matter-note">已声明 ≠ 已加载；勾选仅记录意向，不会建立外部连接或授予权限。</p>
      </>
    case 'sandbox':
      return <div aria-label="发布前沙盒测试验证">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>1. 岗位 SOP 职责</strong>
          <p className="sg-help">{nonEmpty(draft.duty.trim()) ? draft.duty : '尚未填写职责描述；请返回第 2 步补全。'}</p>
        </div>
        <div style={BOUNDARY_BLOCK_STYLE}>
          <strong>2. 岗位默认知识库（支持按角色沉淀）</strong>
          <p className="sg-help">{nonEmpty(draft.knowledge.trim()) ? draft.knowledge : '未指定专属范围，将沿用岗位默认知识库（支持按角色沉淀）。'}</p>
        </div>
        <div style={BOUNDARY_BLOCK_STYLE}>
          <strong>3. 声明取用的扩展能力（已声明 ≠ 已加载）</strong>
          <p className="sg-help">
            {`技能：${draft.skills.length > 0 ? draft.skills.join('、') : '未声明'} · 工具与连接：${draft.tools.length > 0 ? draft.tools.join('、') : '未声明'}（已声明 ≠ 已加载）`}
          </p>
        </div>
        <div style={BOUNDARY_BLOCK_STYLE}>
          <strong>第 6 步 · 发布前测试对话验证（沙盒）</strong>
          <div className="page-tools" style={{ marginTop: 8 }}>
            <input style={{ flex: '1 1 260px', maxWidth: 'none' }} aria-label="沙盒测试输入"
              placeholder={DEFAULT_SANDBOX_PROMPT}
              value={sandboxPrompt}
              onChange={(e) => setSandboxPrompt(e.currentTarget.value)} />
            <button type="button" className="primary-button" aria-label="发送沙箱测试" onClick={onRunSandbox}>
              发送沙箱测试
            </button>
          </div>
          {sandboxReply !== null
            ? <div role="region" aria-label="沙盒测试回复" style={{ ...BOUNDARY_BLOCK_STYLE, background: 'var(--sage-raised)', padding: 12, borderRadius: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span className="control-item-badge">
                  {sandboxReply.report.passed ? '沙盒试检通过（仅本地配置校验）' : '沙盒试检未通过'}
                </span>
                <span className="sg-help">{sandboxReply.summary}</span>
              </div>
              <p style={{ marginTop: 8, marginBottom: 8 }}>{sandboxReply.body}</p>
              <ul className="sg-profile-list" aria-label="规则命中回执">
                {sandboxReply.report.checks.map((item, position) => <li key={item.id}>
                  <span>{String(position + 1).padStart(2, '0')}</span>
                  <div><strong>{`${item.label} · ${item.ok ? '已就绪' : '待补全'}`}</strong><p>{item.detail}</p></div>
                </li>)}
                {sandboxReply.matchedRules.map((rule, idx) => <li key={`rule-${String(idx)}`}>
                  <span>{`R${String(idx + 1)}`}</span>
                  <div><strong>规则命中回执</strong><p>{rule}</p></div>
                </li>)}
              </ul>
            </div>
            : <p className="sg-help" style={{ marginTop: 8 }}>点击「发送沙箱测试」校验 SOP、默认知识库与已声明扩展能力（已声明 ≠ 已加载），并返回结构化回复与规则命中回执。</p>}
        </div>
      </div>
    case 'publish':
      return <>
        <div className="page-tools" style={{ marginBottom: 8 }}>
          <span className="control-item-badge">
            {sandboxReply === null
              ? '尚未运行第 6 步沙盒测试'
              : sandboxReply.report.passed ? '第 6 步沙盒测试通过' : '第 6 步沙盒测试待补全'}
          </span>
          <button type="button" className="text-button" aria-label="返回测试验证" onClick={onJumpToSandbox}>
            返回测试验证
          </button>
        </div>
        <ul className="sg-profile-list" aria-label="草稿汇总">
          {([
            ['起点', draft.origin === 'blank' ? '从空白开始' : `复制自 ${nonEmpty(draft.copyFrom.trim()) ? draft.copyFrom : '未填写来源'}`],
            ['专家名称', draft.name],
            ['岗位名称', draft.role],
            ['职责描述', draft.duty],
            ['沟通风格', draft.style],
            ['知识范围', draft.knowledge],
            ['专业技能（已声明 ≠ 已加载）', draft.skills.join('、')],
            ['工具与连接（已声明 ≠ 已加载）', draft.tools.join('、')],
          ] as const).map(([label, value], position) => <li key={label}>
            <span>{String(position + 1).padStart(2, '0')}</span>
            <div><strong>{label}</strong><p>{!nonEmpty(value.trim()) ? '未填写' : value}</p></div>
          </li>)}
        </ul>
      </>
  }
}

export function NewExpertWizardPage({
  onBack,
  onCreated,
  readoutKnowledge,
  mcpServers,
  initialStep,
  initialDraft,
}: {
  readonly onBack?: () => void
  readonly onCreated?: (expertId: string) => void
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers?: readonly DesktopMcpServer[]
  readonly initialStep?: number
  readonly initialDraft?: Partial<ExpertWizardDraft>
}): ReactNode {
  const clampedInitialStep = initialStep === undefined ? undefined : Math.max(0, Math.min(STEPS.length - 1, initialStep))
  const [index, setIndex] = useState<number>(() => {
    if (clampedInitialStep !== undefined) return clampedInitialStep
    const boot = parseSavedWizardPayload(readBootDraftMap()[WIZARD_DRAFT_STORAGE_KEY])
    return boot?.step ?? 0
  })
  const [draft, setDraft] = useState<ExpertWizardDraft>(() => {
    if (initialDraft !== undefined) return { ...EMPTY_DRAFT, ...initialDraft }
    const boot = parseSavedWizardPayload(readBootDraftMap()[WIZARD_DRAFT_STORAGE_KEY])
    return boot?.draft ?? EMPTY_DRAFT
  })
  const [submitting, setSubmitting] = useState(false)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [sandboxPrompt, setSandboxPrompt] = useState('')
  const [sandboxReply, setSandboxReply] = useState<ExpertSandboxReply | null>(null)
  const [loadedMcpServers, setLoadedMcpServers] = useState<readonly DesktopMcpServer[] | undefined>(undefined)
  const [draftSaveState, setDraftSaveState] = useState<'saved' | 'saving' | 'failed'>('saved')
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() => {
    const boot = parseSavedWizardPayload(readBootDraftMap()[WIZARD_DRAFT_STORAGE_KEY])
    return boot?.savedAt ?? null
  })

  const draftRecordRef = useRef<Record<string, string>>(readBootDraftMap())
  const latestStateRef = useRef<{ readonly step: number; readonly draft: ExpertWizardDraft }>({ step: index, draft })
  const dirtyRef = useRef(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  const settingsLoadRef = useRef<Promise<void>>(Promise.resolve())
  latestStateRef.current = { step: index, draft }

  const persistDraftNow = useCallback((nextStep: number, nextDraft: ExpertWizardDraft, clear = false): void => {
    if (typeof fetch !== 'function') return
    const savedAt = new Date().toISOString()
    const serialized = clear ? null : JSON.stringify({ step: nextStep, draft: nextDraft, savedAt })
    if (mountedRef.current && !clear) setDraftSaveState('saving')
    void settingsLoadRef.current.then(() => {
      const nextMap = buildNextDraftsRecord(draftRecordRef.current, serialized)
      draftRecordRef.current = nextMap
      return Promise.resolve().then(() => fetch(SAGE_SETTINGS_PATH, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ family: 'uiSession', patch: { draftsByMatter: nextMap } }),
      }))
    }).then((res) => {
      if (!mountedRef.current) return
      if (res?.ok === true) {
        setDraftSaveState('saved')
        if (!clear) setLastSavedAt(savedAt)
      } else {
        setDraftSaveState('failed')
      }
    }).catch(() => {
      if (mountedRef.current) setDraftSaveState('failed')
    })
  }, [])

  const schedulePersistDraft = useCallback((nextStep: number, nextDraft: ExpertWizardDraft): void => {
    dirtyRef.current = true
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      persistDraftNow(nextStep, nextDraft)
    }, 120)
  }, [persistDraftNow])

  // Load persisted draft & existing draftsByMatter keys from settings uiSession slot (no browser storage).
  useEffect(() => {
    mountedRef.current = true
    if (typeof fetch === 'function') {
      let active = true
      settingsLoadRef.current = Promise.resolve()
        .then(() => fetch(SAGE_SETTINGS_PATH, { method: 'GET', cache: 'no-store' }))
        .then((res) => (res?.ok === true ? res.json() : null))
        .then((body: unknown) => {
          if (!isRecord(body) || body.state !== 'read' || !isRecord(body.families)) return
          const uiSession = body.families.uiSession
          if (!isRecord(uiSession) || !isRecord(uiSession.draftsByMatter)) return
          const remoteMap: Record<string, string> = {}
          for (const [k, v] of Object.entries(uiSession.draftsByMatter)) {
            if (nonEmpty(k) && typeof v === 'string' && nonEmpty(v)) remoteMap[k] = v
          }
          draftRecordRef.current = remoteMap
          if (!active || dirtyRef.current) return
          const restored = parseSavedWizardPayload(remoteMap[WIZARD_DRAFT_STORAGE_KEY])
          if (restored !== null) {
            if (initialDraft === undefined) setDraft(restored.draft)
            if (clampedInitialStep === undefined) setIndex(restored.step)
            setLastSavedAt(restored.savedAt)
            setDraftSaveState('saved')
          }
        })
        .catch(() => { /* keep in-memory draft if settings route unavailable */ })
      return () => {
        active = false
        mountedRef.current = false
        if (saveTimerRef.current !== null) {
          clearTimeout(saveTimerRef.current)
          saveTimerRef.current = null
          if (dirtyRef.current) persistDraftNow(latestStateRef.current.step, latestStateRef.current.draft)
        }
      }
    }
    return () => { mountedRef.current = false }
  }, [clampedInitialStep, initialDraft, persistDraftNow])

  useEffect(() => {
    if (mcpServers !== undefined) return
    let active = true
    void readDesktopMcpServers().then((cat) => { if (active && cat.state === 'read') setLoadedMcpServers(cat.servers) })
    return () => { active = false }
  }, [mcpServers])

  const effectiveMcpServers = mcpServers ?? loadedMcpServers
  const step = STEPS[index] ?? STEPS[0]!
  const last = index === STEPS.length - 1
  const patch = (next: Partial<ExpertWizardDraft>) => {
    setSandboxReply(null)
    const merged = { ...latestStateRef.current.draft, ...next }
    setDraft(merged)
    schedulePersistDraft(latestStateRef.current.step, merged)
  }
  const goToStep = (nextIndex: number) => {
    const bounded = Math.max(0, Math.min(STEPS.length - 1, nextIndex))
    setIndex(bounded)
    schedulePersistDraft(bounded, latestStateRef.current.draft)
  }
  const runSandbox = () => {
    setSandboxReply(runExpertSandboxTest(draft, sandboxPrompt, {
      ...(readoutKnowledge === undefined ? {} : { readoutKnowledge }),
      ...(effectiveMcpServers === undefined ? {} : { mcpServers: effectiveMcpServers }),
    }))
  }

  const submit = async () => {
    if (submitting || createdId !== null) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const response = await fetch('/.sage/experts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name: draft.name.trim(),
          role: draft.role.trim(),
          duty: draft.duty.trim(),
          style: draft.style,
          skills: draft.skills,
          tools: draft.tools,
          knowledge: draft.knowledge,
        }),
      })
      const body = await response.json() as { state?: string, id?: string, code?: string, message?: string }
      if (body.state === 'saved' && typeof body.id === 'string') {
        if (saveTimerRef.current !== null) {
          clearTimeout(saveTimerRef.current)
          saveTimerRef.current = null
        }
        dirtyRef.current = false
        persistDraftNow(0, EMPTY_DRAFT, true)
        setCreatedId(body.id)
        onCreated?.(body.id)
      } else {
        setSubmitError(body.message ?? body.code ?? 'expert-directory-store-unavailable')
      }
    } catch {
      setSubmitError('expert-directory-store-unavailable')
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    if (onBack === undefined || typeof document === 'undefined') return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        onBack()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  const draftStatusText = draftSaveState === 'saving'
    ? '正在自动保存本地草稿…'
    : draftSaveState === 'failed'
      ? '已保留在当前页内存（草稿写入未确认）'
      : `已自动保存本地草稿 · 断点可恢复${formatSavedTime(lastSavedAt)}`

  return <div className="sage-modal-frosted-backdrop" onClick={() => onBack?.()}>
    <section role="dialog" aria-modal="true" aria-label="新建专家向导" className="sage-wizard-modal" data-step={String(index + 1)} onClick={(e) => e.stopPropagation()}>
      <div className="sage-wizard-modal-head">
        <PageHeader
          title="新建专家"
          subtitle={`第 ${String(index + 1)} / ${String(STEPS.length)} 步 · ${step.name}`}
          {...(onBack === undefined ? {} : {
            secondaryActions: <Button variant="ghost" aria-label="返回专家目录" onClick={onBack}>返回专家目录</Button>,
          })}
        />
        <nav aria-label="七步向导进度">
          <ol aria-label="向导步骤" style={STEPPER_STYLE}>
            {STEPS.map((entry, position) => {
              const state = position < index ? 'done' : position === index ? 'current' : 'pending'
              return <li key={entry.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} data-step-state={state}>
                <button type="button" className="text-button"
                  aria-current={state === 'current' ? 'step' : undefined}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 999,
                    border: state === 'current' ? '1px solid var(--sage-primary)' : '1px solid var(--sage-border-tertiary)',
                    background: state === 'current' ? 'var(--sage-overlay)' : 'var(--sage-surface)',
                    color: state === 'current' ? 'var(--sage-ink)' : state === 'done' ? 'var(--sage-success)' : 'var(--sage-muted)',
                    fontWeight: state === 'current' ? 600 : 500,
                    fontSize: 'var(--sage-fs-sm)',
                  }}
                  onClick={() => goToStep(position)}>
                  {`${String(position + 1)}. ${entry.name}${state === 'done' ? ' ✓' : ''}`}
                </button>
                {position < STEPS.length - 1 ? <span aria-hidden="true" style={{ color: 'var(--sage-faint)' }}>›</span> : null}
              </li>
            })}
          </ol>
        </nav>
      </div>
      <div className="sage-wizard-modal-body">
        <p className="workspace-note" role="status">
          {createdId !== null
            ? `专家已保存到本地目录：${createdId}。自建专家是目录条目，不授予运行时权限；内置目录仍由构建脚本固定为只读设计目录（未授权生产使用）。`
            : '可在这里走完七步并预览专家草稿；提交会把自建专家写入本地专家目录（/.sage/experts）。内置目录由构建脚本固定为只读设计目录（未授权生产使用）。'}
        </p>
        <div className="sg-profile-layout">
          <div className="sg-card">
            <StepFields
              step={step.id}
              draft={draft}
              patch={patch}
              readoutKnowledge={readoutKnowledge}
              sandboxPrompt={sandboxPrompt}
              setSandboxPrompt={setSandboxPrompt}
              sandboxReply={sandboxReply}
              onRunSandbox={runSandbox}
              onJumpToSandbox={() => goToStep(5)}
            />
          </div>
          <details className="sage-wizard-preview-details" open={last}>
            <summary>实时预览：{!nonEmpty(draft.name.trim()) ? '未命名专家' : draft.name}</summary>
            <section className="sg-card" aria-label="专家草稿预览">
              <span className="sg-badge">实时预览</span>
              <p className="sg-help">1. 岗位 SOP 职责</p>
              <h2>{!nonEmpty(draft.name.trim()) ? '未命名专家' : draft.name}</h2>
              <p>{!nonEmpty(draft.role.trim()) ? '岗位名称待填写' : draft.role}</p>
              <div style={BOUNDARY_BLOCK_STYLE}>
                <p>{!nonEmpty(draft.duty.trim()) ? '职责描述待填写。' : draft.duty}</p>
              </div>
              <div style={BOUNDARY_BLOCK_STYLE}>
                <h2>2. 岗位默认知识库（支持按角色沉淀）</h2>
                <p>{!nonEmpty(draft.knowledge.trim()) ? '未填写' : draft.knowledge}</p>
                <p className="sg-help">支持按角色沉淀：仅作为该岗位默认知识范围，不混入其他角色目录。</p>
              </div>
              <div style={BOUNDARY_BLOCK_STYLE}>
                <h2>3. 声明取用的扩展能力（已声明 ≠ 已加载）</h2>
                <div className="sg-traits" aria-label="预览技能">
                  {draft.skills.length === 0
                    ? <span className="sg-tag">未选择技能</span>
                    : draft.skills.map(skill => <span key={skill} className="sg-tag">{skill}</span>)}
                </div>
                <div className="sg-traits" aria-label="预览工具">
                  {draft.tools.length === 0
                    ? <span className="sg-tag">未选择工具</span>
                    : draft.tools.map(tool => <span key={tool} className="sg-tag">{tool}</span>)}
                </div>
              </div>
            </section>
          </details>
        </div>
      </div>
      <footer className="sage-wizard-modal-foot">
        <div className="wizard-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span className="sg-help" role="status" aria-label="草稿自动保存状态" data-draft-save-state={draftSaveState}>{draftStatusText}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="text-button" aria-label="上一步" disabled={index === 0}
              onClick={() => goToStep(index - 1)}>上一步</button>
            {last
              ? createdId !== null
                ? <button type="button" className="text-button" aria-label="返回专家目录" onClick={onBack}>返回专家目录</button>
                : <button type="button" className="primary-button" aria-label="创建专家" aria-describedby="new-expert-required-note"
                  disabled={submitting || !nonEmpty(draft.name.trim()) || !nonEmpty(draft.role.trim()) || !nonEmpty(draft.duty.trim())}
                  onClick={() => { void submit() }}>
                  {submitting ? '发布中…' : '创建专家'}
                </button>
              : <button type="button" className="primary-button" aria-label="下一步"
                onClick={() => goToStep(index + 1)}>{index === 5 ? '下一步：发布' : '下一步'}</button>}
          </div>
        </div>
        {last && createdId === null
          ? <p id="new-expert-required-note" className="new-matter-note">必填：专家名称、岗位名称、职责描述。三项分别在「身份」与「职责」步填写。</p>
          : null}
        {submitError === null ? null : <p className="workspace-note" role="alert">创建失败：{submitError}</p>}
      </footer>
    </section>
  </div>
}
