import { useEffect, useState, type ReactNode } from 'react'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { presetSkillHasBody } from '../../../experts/preset-skill-bodies.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { readDesktopMcpServers, type DesktopMcpServer } from '../lifecycle-actions.js'
import { FormField } from '../ui/form-field.js'
import { Button } from '../ui/button.js'
import { PageHeader } from '../ui/page-header.js'

export function generateExpertDraftFromSentence(prompt: string): Partial<Draft> {
  const clean = prompt.trim()
  if (clean === '') return {}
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

/** 新建专家向导（帧 32-38 七步及 32b 三部分装配边界与本地沙盒试检）。
 *
 *  自建专家通过 POST /.sage/experts 作为设备本地目录条目（USR-*）保存，仅作配置记录，
 *  不授予运行时权限。内置目录仍由 `scripts/experts/renderer-assets.mjs` 从
 *  `assets/experts/expert-registry.json` 生成只读条目（固定 3/50/53），不可由向导改写。 */

type StepId = 'origin' | 'identity' | 'soul' | 'skills' | 'tools' | 'knowledge' | 'confirm'

const STEPS: readonly { readonly id: StepId, readonly name: string, readonly collects: string }[] = [
  { id: 'origin', name: '起点', collects: '从空白开始，或从现有专家复制一份草稿' },
  { id: 'identity', name: '身份与职责', collects: '岗位名称、对外称呼、负责事项与不负责的事项' },
  { id: 'soul', name: '灵魂', collects: '工作风格与取舍原则' },
  { id: 'skills', name: '专业技能', collects: '该岗位要用的技能清单' },
  { id: 'tools', name: '工具与连接', collects: '需要的外部连接与工具授权' },
  { id: 'knowledge', name: '知识', collects: '可引用的知识库与资料范围' },
  { id: 'confirm', name: '确认创建', collects: '汇总以上内容并提交' },
]

type Draft = {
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

const EMPTY_DRAFT: Draft = {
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

/** 32b 确定性本地配置试检：只检查三部分装配边界，不触发模型推理或远端调用。 */
export function evaluateExpertDraftSandbox(
  draft: Pick<Draft, 'name' | 'role' | 'duty' | 'style' | 'skills' | 'tools' | 'knowledge'>,
  context?: ExpertDraftSandboxContext,
): ExpertDraftSandboxReport {
  const sopOk = draft.name.trim() !== '' && draft.role.trim() !== '' && draft.duty.trim() !== ''
  const knowledgeRead = context?.readoutKnowledge?.state === 'read' ? context.readoutKnowledge : null
  const knowledgeText = draft.knowledge.trim()
  const matchedKbCount = knowledgeRead === null || knowledgeText === ''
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
        ? (draft.style.trim() === '' ? '身份与职责完整，工作风格将使用默认结构化表达。' : `身份与职责完整（风格：${draft.style.trim().slice(0, 32)}）。`)
        : '缺少必填项：专家名称、岗位名称或职责描述。',
    },
    {
      id: 'kb',
      label: '2. 岗位默认知识库（支持按角色沉淀）',
      ok: true,
      detail: knowledgeText === ''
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

const SKILL_OPTIONS = ['需求分析', '任务拆解', '方案设计', '数据分析', '文档撰写'] as const
const TOOL_OPTIONS = ['工作区文件', '知识库检索', '代码执行', '外部连接'] as const

function toggle(list: readonly string[], value: string): readonly string[] {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

function StepFields({ step, draft, patch }: {
  readonly step: StepId
  readonly draft: Draft
  readonly patch: (next: Partial<Draft>) => void
}): ReactNode {
  const [oneLinePrompt, setOneLinePrompt] = useState('')
  switch (step) {
    case 'origin':
      return <>
        <FormField label="一句话生成专家草稿" variant="matter">
          <div className="settings-observed-row">
            <input aria-label="一句话描述想创建的专家" placeholder="例如：帮我建一位熟悉德国包装法与欧站申诉的合规专家"
              value={oneLinePrompt} onChange={(e) => setOneLinePrompt(e.currentTarget.value)} />
            <button type="button" className="text-button" aria-label="生成专家草稿"
              disabled={oneLinePrompt.trim() === ''}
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
              const matched = val.trim() === ''
                ? undefined
                : EXPERT_REGISTRY.experts.find((expert) => expert.alias === val.trim() || expert.title === val.trim() || expert.id === val.trim())
              if (matched !== undefined) {
                patch({
                  copyFrom: val,
                  ...(draft.name.trim() === '' ? { name: `${matched.alias}（副本）` } : {}),
                  ...(draft.role.trim() === '' ? { role: matched.title } : {}),
                  ...(draft.duty.trim() === '' ? { duty: matched.mission } : {}),
                  ...(draft.style.trim() === '' ? { style: matched.personality } : {}),
                })
              } else {
                patch({ copyFrom: val })
              }
            }} />
        </FormField>}
      </>
    case 'identity':
      return <>
        <FormField label="专家名称" variant="matter">
          <input aria-label="专家名称" aria-required="true" placeholder="例如：衡远" value={draft.name}
            onChange={event => patch({ name: event.currentTarget.value })} />
        </FormField>
        <FormField label="岗位名称" variant="matter">
          <input aria-label="岗位名称" aria-required="true" placeholder="例如：经营目标与资源统筹" value={draft.role}
            onChange={event => patch({ role: event.currentTarget.value })} />
        </FormField>
        <FormField label="职责描述" variant="matter">
          <textarea aria-label="职责描述" aria-required="true" rows={3} placeholder="写清负责什么、不负责什么" value={draft.duty}
            onChange={event => patch({ duty: event.currentTarget.value })} />
        </FormField>
      </>
    case 'soul':
      return <FormField label="沟通风格" variant="matter">
        <textarea aria-label="沟通风格" rows={3} placeholder="例如：先给结论，再给依据；不确定时先说明假设" value={draft.style}
          onChange={event => patch({ style: event.currentTarget.value })} />
      </FormField>
    case 'skills':
      return <>
        <div className="sg-traits" role="group" aria-label="专业技能选择">
          {SKILL_OPTIONS.map(skill => <label key={skill} className="sg-tag">
            <input type="checkbox" checked={draft.skills.includes(skill)}
              onChange={() => patch({ skills: toggle(draft.skills, skill) })} />{skill}
          </label>)}
        </div>
        <p className="new-matter-note">技能清单只是草稿内容；挂载与授权不在本向导内发生。</p>
      </>
    case 'tools':
      return <>
        <div className="sg-traits" role="group" aria-label="工具与连接选择">
          {TOOL_OPTIONS.map(tool => <label key={tool} className="sg-tag">
            <input type="checkbox" checked={draft.tools.includes(tool)}
              onChange={() => patch({ tools: toggle(draft.tools, tool) })} />{tool}
          </label>)}
        </div>
        <p className="new-matter-note">勾选只记录意向，不会建立任何外部连接。</p>
      </>
    case 'knowledge':
      return <FormField label="可引用的知识范围" variant="matter">
        <textarea aria-label="知识范围" rows={3} placeholder="例如：产品文档、历史交付物、经营周报" value={draft.knowledge}
          onChange={event => patch({ knowledge: event.currentTarget.value })} />
      </FormField>
    case 'confirm':
      return <ul className="sg-profile-list" aria-label="草稿汇总">
        {([
          ['起点', draft.origin === 'blank' ? '从空白开始' : `复制自 ${draft.copyFrom.trim() === '' ? '未填写来源' : draft.copyFrom}`],
          ['专家名称', draft.name],
          ['岗位名称', draft.role],
          ['职责描述', draft.duty],
          ['沟通风格', draft.style],
          ['专业技能', draft.skills.join('、')],
          ['工具与连接', draft.tools.join('、')],
          ['知识范围', draft.knowledge],
        ] as const).map(([label, value], position) => <li key={label}>
          <span>{String(position + 1).padStart(2, '0')}</span>
          <div><strong>{label}</strong><p>{value.trim() === '' ? '未填写' : value}</p></div>
        </li>)}
      </ul>
  }
}

export function NewExpertWizardPage({ onBack, onCreated, readoutKnowledge, mcpServers }: {
  readonly onBack?: () => void
  readonly onCreated?: (expertId: string) => void
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers?: readonly DesktopMcpServer[]
}): ReactNode {
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [submitting, setSubmitting] = useState(false)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [sandboxReport, setSandboxReport] = useState<ExpertDraftSandboxReport | null>(null)
  const [sampleQuestion, setSampleQuestion] = useState('')
  const [assemblyPreview, setAssemblyPreview] = useState<string | null>(null)
  const [loadedMcpServers, setLoadedMcpServers] = useState<readonly DesktopMcpServer[] | undefined>(undefined)
  useEffect(() => {
    if (mcpServers !== undefined) return
    let active = true
    void readDesktopMcpServers().then((cat) => { if (active && cat.state === 'read') setLoadedMcpServers(cat.servers) })
    return () => { active = false }
  }, [mcpServers])
  const effectiveMcpServers = mcpServers ?? loadedMcpServers
  const step = STEPS[index] ?? STEPS[0]!
  const last = index === STEPS.length - 1
  const patch = (next: Partial<Draft>) => { setSandboxReport(null); setAssemblyPreview(null); setDraft(current => ({ ...current, ...next })) }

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
  return <section className="welcome-content partition-page" aria-label="新建专家">
    <PageHeader
      title="新建专家"
      subtitle={`第 ${String(index + 1)} / ${String(STEPS.length)} 步 · ${step.name}`}
      {...(onBack === undefined ? {} : {
        secondaryActions: <Button variant="ghost" aria-label="返回专家目录" onClick={onBack}>返回专家目录</Button>,
      })}
    />
    <p className="workspace-note" role="status">
      {createdId !== null
        ? `专家已保存到本地目录：${createdId}。自建专家是目录条目，不授予运行时权限；内置目录仍由构建脚本固定为只读设计目录（未授权生产使用）。`
        : '可在这里走完七步并预览专家草稿；提交会把自建专家写入本地专家目录（/.sage/experts）。内置目录由构建脚本固定为只读设计目录（未授权生产使用）。'}
    </p>
    <div className="sg-profile-layout">
      <div className="sg-card">
        <ol className="workspace-list partition-list" aria-label="向导步骤">
          {STEPS.map((entry, position) => <li key={entry.id} className="matter-row partition-row"
            data-step-state={position < index ? 'done' : position === index ? 'current' : 'pending'}>
            <div className="partition-row-main">
              <strong>{`${String(position + 1)}. ${entry.name}`}</strong>
              <small>{entry.collects}</small>
            </div>
            {position === index ? <span className="control-item-badge">当前</span> : null}
          </li>)}
        </ol>
        <div className="sg-divider" />
        <StepFields step={step.id} draft={draft} patch={patch} />
      </div>
      <aside className="sg-card" aria-label="专家草稿预览">
        <span className="sg-badge">实时预览</span>
        <p className="sg-help">1. 岗位 SOP 职责</p>
        <h2>{draft.name.trim() === '' ? '未命名专家' : draft.name}</h2>
        <p>{draft.role.trim() === '' ? '岗位名称待填写' : draft.role}</p>
        <div className="sg-divider" />
        <p>{draft.duty.trim() === '' ? '职责描述待填写。' : draft.duty}</p>
        <div className="sg-divider" />
        <h2>知识范围 · 岗位默认知识库（支持按角色沉淀）</h2>
        <p>{draft.knowledge.trim() === '' ? '未填写' : draft.knowledge}</p>
        <p className="sg-help">支持按角色沉淀：仅作为该岗位默认知识范围，不混入其他角色目录。</p>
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
        <p className="sg-help">提交前草稿只保存在本页内存中；提交后写入本机专家目录（USR- 条目，不授予运行时权限）。</p>
      </aside>
    </div>
    <div className="wizard-actions">
      <button type="button" className="text-button" aria-label="上一步" disabled={index === 0}
        onClick={() => setIndex(value => Math.max(0, value - 1))}>上一步</button>
      {last
        ? <>
          <button type="button" className="text-button" aria-label="执行配置试检"
            onClick={() => setSandboxReport(evaluateExpertDraftSandbox(draft, {
              ...(readoutKnowledge === undefined ? {} : { readoutKnowledge }),
              ...(effectiveMcpServers === undefined ? {} : { mcpServers: effectiveMcpServers }),
            }))}>执行配置试检</button>
          {createdId !== null
            ? <button type="button" className="text-button" aria-label="返回专家目录" onClick={onBack}>返回专家目录</button>
            : <button type="button" className="text-button" aria-label="创建专家" aria-describedby="new-expert-required-note"
              disabled={submitting || draft.name.trim() === '' || draft.role.trim() === '' || draft.duty.trim() === ''}
              onClick={() => { void submit() }}>
              {submitting ? '创建中…' : '创建专家'}
            </button>}
        </>
        : <button type="button" className="text-button" aria-label="下一步"
          onClick={() => setIndex(value => Math.min(STEPS.length - 1, value + 1))}>下一步</button>}
    </div>
    {last
      ? <section className="sg-card" aria-label="本地沙盒试跑装配">
        <div className="page-tools">
          <input aria-label="沙盒试跑示例问题" placeholder="输入示例问题以预览注入装配（仅本地校验，不调用模型）"
            value={sampleQuestion} onChange={(e) => setSampleQuestion(e.currentTarget.value)} />
          <button type="button" className="text-button" aria-label="本地试跑装配预览"
            onClick={() => {
              const q = sampleQuestion.trim() || '请按岗位职责评估当前任务重点。'
              setAssemblyPreview([
                '【仅本地装配试检，不触发模型推理或远端调用】',
                `岗位 SOP：${draft.name.trim() || '未命名'}（${draft.role.trim() || '岗位待定'}）— ${draft.duty.trim() || '职责待补充'}`,
                `知识范围：${draft.knowledge.trim() || '岗位默认知识库'}`,
                `声明能力：技能 ${draft.skills.length > 0 ? draft.skills.join('、') : '未声明'}；工具 ${draft.tools.length > 0 ? draft.tools.join('、') : '未声明'}`,
                `示例输入：${q}`,
              ].join('\n'))
            }}>本地试跑装配预览</button>
        </div>
        {assemblyPreview !== null
          ? <pre className="extension-sop-pre" aria-label="本地装配预览结果"><code>{assemblyPreview}</code></pre>
          : null}
      </section>
      : null}
    {last && sandboxReport !== null
      ? <section className="sg-card" aria-label="发布前沙盒试检">
        <span className="control-item-badge">{sandboxReport.passed ? '沙盒试检通过（仅本地配置校验）' : '沙盒试检未通过'}</span>
        <ul className="sg-profile-list" aria-label="沙盒试检检查项">
          {sandboxReport.checks.map((item, position) => <li key={item.id}>
            <span>{String(position + 1).padStart(2, '0')}</span>
            <div><strong>{`${item.label} · ${item.ok ? '已就绪' : '待补全'}`}</strong><p>{item.detail}</p></div>
          </li>)}
        </ul>
      </section>
      : null}
    {last && createdId === null
      ? <p id="new-expert-required-note" className="new-matter-note">必填：专家名称、岗位名称、职责描述。三项都在「身份与职责」步填写。</p>
      : null}
    {submitError === null ? null : <p className="workspace-note" role="alert">创建失败：{submitError}</p>}
  </section>
}
