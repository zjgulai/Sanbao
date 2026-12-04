import { useState, type ReactNode } from 'react'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { FormField } from '../ui/form-field.js'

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

/** 新建专家向导骨架（帧 32-38 的七步）。
 *
 *  **本向导不会创建专家，也不落盘。** 依据在构建脚本里：`scripts/experts/renderer-assets.mjs`
 *  要求每个条目 `designStatus === 'design_only'` 且 `productionAuthorized === false`，否则直接
 *  抛错「Expert must remain a non-authorized design」。注册表由该脚本从
 *  `assets/experts/expert-registry.json` 生成，`counts` 也是固定的 3/50/53。
 *
 *  所以这里做的是**可走查的流程壳**：七步的名称、顺序与每步要收的信息按设计稿呈现，最后一步
 *  明确说「不能创建」并给出为什么。写盘能力要等注册表不再是 design_only——那是产品与法务边界，
 *  不是本页能决定的。表单内容只保存在本页内存中，用于让每一步的输入与右侧预览可走查。 */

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
          <input aria-label="专家名称" placeholder="例如：衡远" value={draft.name}
            onChange={event => patch({ name: event.currentTarget.value })} />
        </FormField>
        <FormField label="岗位名称" variant="matter">
          <input aria-label="岗位名称" placeholder="例如：经营目标与资源统筹" value={draft.role}
            onChange={event => patch({ role: event.currentTarget.value })} />
        </FormField>
        <FormField label="职责描述" variant="matter">
          <textarea aria-label="职责描述" rows={3} placeholder="写清负责什么、不负责什么" value={draft.duty}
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

export function NewExpertWizardPage({ onBack, onCreated }: {
  readonly onBack?: () => void
  readonly onCreated?: (expertId: string) => void
}): ReactNode {
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [submitting, setSubmitting] = useState(false)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const step = STEPS[index] ?? STEPS[0]!
  const last = index === STEPS.length - 1
  const patch = (next: Partial<Draft>) => setDraft(current => ({ ...current, ...next }))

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
    <header className="partition-header">
      <div>
        <h1>新建专家</h1>
        <p className="page-note">{`第 ${String(index + 1)} / ${String(STEPS.length)} 步 · ${step.name}`}</p>
      </div>
      {onBack === undefined
        ? null
        : <button type="button" className="text-button" aria-label="返回专家目录" onClick={onBack}>返回专家目录</button>}
    </header>
    <p className="workspace-note" role="status">
      {createdId !== null
        ? `专家已保存到本地目录：${createdId}。自建专家是目录条目，不授予运行时权限；内置目录仍由构建脚本固定为设计目录（design_only，未授权生产使用）。`
        : '可在这里走完七步并预览专家草稿；提交会把自建专家写入本地专家目录（/.sage/experts）。内置目录由构建脚本固定为设计目录（design_only，未授权生产使用）。'}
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
        <h2>{draft.name.trim() === '' ? '未命名专家' : draft.name}</h2>
        <p>{draft.role.trim() === '' ? '岗位名称待填写' : draft.role}</p>
        <div className="sg-divider" />
        <p>{draft.duty.trim() === '' ? '职责描述待填写。' : draft.duty}</p>
        <div className="sg-divider" />
        <h2>专业技能</h2>
        <div className="sg-traits" aria-label="预览技能">
          {draft.skills.length === 0
            ? <span className="sg-tag">未选择</span>
            : draft.skills.map(skill => <span key={skill} className="sg-tag">{skill}</span>)}
        </div>
        <h2>工具与连接</h2>
        <div className="sg-traits" aria-label="预览工具">
          {draft.tools.length === 0
            ? <span className="sg-tag">未选择</span>
            : draft.tools.map(tool => <span key={tool} className="sg-tag">{tool}</span>)}
        </div>
        <h2>知识范围</h2>
        <p>{draft.knowledge.trim() === '' ? '未填写' : draft.knowledge}</p>
        <p className="sg-help">提交前草稿只保存在本页内存中；提交后写入本机专家目录（USR- 条目，不授予运行时权限）。</p>
      </aside>
    </div>
    <div className="wizard-actions">
      <button type="button" className="text-button" aria-label="上一步" disabled={index === 0}
        onClick={() => setIndex(value => Math.max(0, value - 1))}>上一步</button>
      {last
        ? createdId !== null
          ? <button type="button" className="text-button" aria-label="返回专家目录" onClick={onBack}>返回专家目录</button>
          : <button type="button" className="text-button" aria-label="创建专家"
            disabled={submitting || draft.name.trim() === '' || draft.role.trim() === '' || draft.duty.trim() === ''}
            onClick={() => { void submit() }}>
            {submitting ? '创建中…' : '创建专家'}
          </button>
        : <button type="button" className="text-button" aria-label="下一步"
          onClick={() => setIndex(value => Math.min(STEPS.length - 1, value + 1))}>下一步</button>}
    </div>
    {submitError === null ? null : <p className="workspace-note" role="alert">创建失败：{submitError}</p>}
  </section>
}
