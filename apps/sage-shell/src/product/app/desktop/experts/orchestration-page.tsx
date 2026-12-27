import { useEffect, useState, type ReactNode } from 'react'
import type { Page } from '../desktop-home-content.js'
import type { DesktopPlaybook, DesktopPlaybookRun, DesktopPlaybookRunStep } from '../client/client.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Button } from '../ui/button.js'
import { ExpertPortrait, resolveExpertAvatarUrl, useActiveSageStyle } from '../ui/expert-avatar.js'
import { PageHeader } from '../ui/page-header.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { fetchSessionSubRuns, type DesktopSubRuns } from '../lifecycle-actions.js'
import { fetchCustomExperts, type CustomExpertEntry } from './expert-directory.js'
import type { PlaybookDraft } from './playbook-actions.js'
import { OrchestrationEvolutionSection } from './orchestration-evolution-section.js'
import {
  ORCHESTRATION_PHASES,
  OrchestrationStepInspector,
  classifyStepPhaseIndex,
  type SwimlaneStepInspectItem,
} from './orchestration-step-inspector.js'

const RUN_STEP_STATUS_LABEL: Record<DesktopPlaybookRunStep['status'], string> = {
  unrun: '未执行',
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
  skipped: '已跳过',
}

interface SwimlaneStepNode extends SwimlaneStepInspectItem {}

interface PlacedSwimlaneNode extends SwimlaneStepNode {
  readonly laneIndex: number
  readonly waveIndex: number
  readonly x: number
  readonly y: number
}

function buildSwimlaneLayout(
  steps: readonly SwimlaneStepNode[],
  customExperts: readonly CustomExpertEntry[],
): {
  readonly lanes: readonly { readonly key: string, readonly label: string }[]
  readonly nodes: readonly PlacedSwimlaneNode[]
  readonly edges: readonly { readonly from: PlacedSwimlaneNode, readonly to: PlacedSwimlaneNode }[]
  readonly width: number
  readonly height: number
} {
  const laneOrder: string[] = []
  const laneLabels = new Map<string, string>()
  for (const st of steps) {
    const key = st.expertRef ?? '__default__'
    if (!laneLabels.has(key)) {
      laneOrder.push(key)
      if (st.expertRef === null) {
        laneLabels.set(key, '默认通道')
      } else {
        const exp = EXPERT_REGISTRY.experts.find((e) => e.id === st.expertRef)
        if (exp !== undefined) {
          laneLabels.set(key, `${exp.alias} · ${exp.title}`)
        } else {
          const custom = customExperts.find((entry) => entry.expertId === st.expertRef)
          laneLabels.set(key, custom !== undefined ? `${custom.name} · ${custom.role}` : st.expertRef)
        }
      }
    }
  }
  const waveByOrd = new Map<number, number>()
  for (const st of steps) {
    const deps = st.dependsOn !== undefined ? st.dependsOn : (st.ordinal > 1 ? [st.ordinal - 1] : [])
    let maxDepWave = -1
    for (const d of deps) {
      const w = waveByOrd.get(d)
      if (w !== undefined && w > maxDepWave) maxDepWave = w
    }
    waveByOrd.set(st.ordinal, maxDepWave + 1)
  }
  const LANE_HEADER_W = 160
  const WAVE_COL_W = 220
  const LANE_H = 76
  const NODE_H = 48
  const maxWave = Math.max(0, ...waveByOrd.values())
  const width = Math.max(640, LANE_HEADER_W + (maxWave + 1) * WAVE_COL_W + 32)
  const height = Math.max(120, laneOrder.length * LANE_H + 24)

  const nodeByOrd = new Map<number, PlacedSwimlaneNode>()
  const nodes: PlacedSwimlaneNode[] = steps.map((st) => {
    const key = st.expertRef ?? '__default__'
    const laneIndex = Math.max(0, laneOrder.indexOf(key))
    const waveIndex = waveByOrd.get(st.ordinal) ?? 0
    const x = LANE_HEADER_W + waveIndex * WAVE_COL_W + 20
    const y = laneIndex * LANE_H + Math.round((LANE_H - NODE_H) / 2) + 12
    const placed: PlacedSwimlaneNode = { ...st, laneIndex, waveIndex, x, y }
    nodeByOrd.set(st.ordinal, placed)
    return placed
  })

  const edges: { readonly from: PlacedSwimlaneNode, readonly to: PlacedSwimlaneNode }[] = []
  for (const st of nodes) {
    const deps = st.dependsOn !== undefined ? st.dependsOn : (st.ordinal > 1 ? [st.ordinal - 1] : [])
    for (const depOrd of deps) {
      const from = nodeByOrd.get(depOrd)
      if (from !== undefined) edges.push({ from, to: st })
    }
  }
  return {
    lanes: laneOrder.map((key) => ({ key, label: laneLabels.get(key) ?? key })),
    nodes,
    edges,
    width,
    height,
  }
}

/** 编排视图（帧 21）与存为 Playbook（帧 22）。
 *
 *  ADR-0441 / B6 之后 Playbook 域已存在：`PlaybookRecord`（name + steps[{ordinal,instruction,
 *  expertRef}] + savedFrom）经 `POST /.sage/playbook` 存取，自动化定义可绑定并发起运行记录。
 *  ADR-0493 P1 建立步级状态契约（unrun / running / succeeded / failed / skipped）：在多专家
 *  执行引擎（P2）接通前，运行记录中各步骤诚实呈现为「未执行」，不伪造完成状态。 */

function depsToSelectValue(idx: number, dependsOn?: readonly number[]): string {
  if (dependsOn === undefined || idx === 0) return ''
  if (dependsOn.length === 0) return 'parallel'
  if (idx >= 2 && dependsOn.length === idx && dependsOn.every((dep, i) => dep === i + 1)) return 'all-prev'
  if (dependsOn.length === 1 && dependsOn[0]! >= 1 && dependsOn[0]! <= idx) return `dep:${String(dependsOn[0]!)}`
  return ''
}

export function OrchestrationPage({ navigate, onReturnToSession, playbooks, playbookRuns, onSaved, onUpdated, onDeleted, onRunPlaybook, initialDraft, onConsumedDraft }: {
  readonly navigate?: (page: Page) => void
  readonly onReturnToSession?: () => void
  readonly playbooks?: readonly DesktopPlaybook[]
  readonly playbookRuns?: readonly DesktopPlaybookRun[]
  /** Present only when the store is writable; absent keeps the honest "not wired" answer. */
  readonly onSaved?: (request: { readonly name: string; readonly steps: readonly { readonly instruction: string, readonly expertRef: string | null, readonly dependsOn?: readonly number[] }[] }) => Promise<string | null>
  readonly onUpdated?: (request: { readonly playbookRef: string; readonly name: string; readonly steps: readonly { readonly instruction: string, readonly expertRef: string | null, readonly dependsOn?: readonly number[] }[] }) => Promise<string | null>
  readonly onDeleted?: (playbookRef: string) => Promise<string | null>
  readonly onRunPlaybook?: (playbookRef: string) => Promise<string | null>
  readonly initialDraft?: PlaybookDraft | null
  readonly onConsumedDraft?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const activeStyle = useActiveSageStyle()
  const [name, setName] = useState('')
  const [steps, setSteps] = useState('')
  const [stepExperts, setStepExperts] = useState<Record<number, string>>({})
  const [stepDeps, setStepDeps] = useState<Record<number, string>>({})
  const [editingPlaybookRef, setEditingPlaybookRef] = useState<string | null>(null)
  const [confirmDeleteRef, setConfirmDeleteRef] = useState<string | null>(null)
  const [selectedCanvasTarget, setSelectedCanvasTarget] = useState<string>('')
  const [focusedStepOrdinal, setFocusedStepOrdinal] = useState<number | null>(null)
  const [customExperts, setCustomExperts] = useState<readonly CustomExpertEntry[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void fetchCustomExperts().then((rows) => {
      if (!active) return
      setCustomExperts((current) => current.length === rows.length
        && current.every((entry, idx) => entry.expertId === rows[idx]?.expertId) ? current : rows)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (initialDraft === undefined || initialDraft === null) return
    setName(initialDraft.name)
    setSteps(initialDraft.steps.map((st) => st.instruction).join('\n'))
    const expertsMap: Record<number, string> = {}
    initialDraft.steps.forEach((st, idx) => {
      if (st.expertRef !== '') expertsMap[idx] = st.expertRef
    })
    setStepExperts(expertsMap)
    setStepDeps({})
    setNoticeForDraft()
    onConsumedDraft?.()
  }, [initialDraft, onConsumedDraft])

  const setNoticeForDraft = () => {
    setNote('已从团队预填协同步骤，确认后可保存为协作流程。')
  }

  const parsedSteps = steps.split('\n').map(line => line.trim()).filter(line => line !== '')
  const expertAliasFor = (expertRef: string | null): string | null => {
    if (expertRef === null) return null
    const exp = EXPERT_REGISTRY.experts.find((e) => e.id === expertRef)
    if (exp !== undefined) return exp.alias
    return customExperts.find((entry) => entry.expertId === expertRef)?.name ?? expertRef
  }
  const resolveStepDeps = (idx: number): readonly number[] | undefined => {
    const mode = stepDeps[idx] ?? ''
    if (mode === '' || idx === 0) return undefined
    if (mode === 'parallel') return []
    if (mode === 'all-prev') return Array.from({ length: idx }, (_, i) => i + 1)
    if (mode.startsWith('dep:')) {
      const n = Number(mode.slice(4))
      if (Number.isSafeInteger(n) && n >= 1 && n <= idx) return [n]
    }
    return undefined
  }
  const resolveStepExpert = (instruction: string, idx: number): { readonly instruction: string, readonly expertRef: string | null, readonly dependsOn?: readonly number[] } => {
    const dependsOn = resolveStepDeps(idx)
    const depField = dependsOn === undefined ? {} : { dependsOn }
    const picked = stepExperts[idx]
    if (picked !== undefined && picked !== '') return { instruction, expertRef: picked, ...depField }
    const m = instruction.match(/^@([^\s:：]+)[:：\s]+(.+)$/u)
    if (m !== null) {
      const target = m[1]!.trim()
      const found = EXPERT_REGISTRY.experts.find((e) => e.id === target || e.alias === target || e.title === target)
      if (found !== undefined) return { instruction: m[2]!.trim(), expertRef: found.id, ...depField }
      const custom = customExperts.find((e) => e.expertId === target || e.name === target || e.role === target)
      if (custom !== undefined) return { instruction: m[2]!.trim(), expertRef: custom.expertId, ...depField }
    }
    return { instruction, expertRef: null, ...depField }
  }
  const formatDepsTag = (ordinal: number, dependsOn?: readonly number[]): string => {
    if (dependsOn === undefined) return ''
    if (dependsOn.length === 0) return ordinal > 1 ? ' [∥并行]' : ''
    return ` [依赖#${dependsOn.join(',#')}]`
  }
  const editing = editingPlaybookRef !== null
  const formWritable = editing ? onUpdated !== undefined : onSaved !== undefined
  const canSave = formWritable && name.trim() !== '' && parsedSteps.length > 0 && !busy
  return <section className="welcome-content partition-page" aria-label={copy.experts.workflowTitle}>
    <PageHeader
      title={copy.experts.workflowTitle}
      subtitle={copy.experts.workflowSubtitle}
      infoTooltip="编排多位领域专家串并行交接顺序，可随时试跑或沉淀为自动化定期规则。"
      infoTooltipLabel="协作流程规则说明"
      {...(navigate === undefined && onReturnToSession === undefined ? {} : {
        secondaryActions: <>
          {onReturnToSession !== undefined
            ? <Button variant="ghost" aria-label="返回对话" onClick={onReturnToSession}>返回对话</Button>
            : null}
          {navigate !== undefined
            ? <Button variant="ghost" aria-label={copy.common.backHome} onClick={() => navigate('新任务')}>{copy.common.backHome}</Button>
            : null}
        </>,
      })}
    />
    <p className="workspace-note" role="status">
      {(playbookRuns ?? []).length > 0
        ? `共 ${String(playbookRuns!.length)} 条运行记录，下方可看每一步进展与分工图。`
        : '配置好专家顺序和分工后，可随时运行或加入定时任务。'}
    </p>
    <section className="usage-card" aria-label={copy.experts.workflowSaveTitle}>
      <h2>{editing ? '编辑协作流程' : copy.experts.workflowSaveTitle}</h2>
      <p className="page-note">{copy.experts.workflowSaveHint}</p>
      <label className="workspace-create-field">流程名称
        <input aria-label="流程名称" value={name} disabled={!formWritable || busy}
          placeholder="例如：每晚上架前检查" onChange={event => setName(event.currentTarget.value)} />
      </label>
      <label className="workspace-create-field">步骤（每行一步，可写 @专家名 或在下方选择）
        <textarea aria-label="流程步骤" rows={4} value={steps} disabled={!formWritable || busy}
          placeholder={'核对库存与价格\n生成上架文案\n交付前复核资质'} onChange={event => setSteps(event.currentTarget.value)} />
      </label>
      {parsedSteps.length > 0 && formWritable
        ? <ul className="workspace-list" aria-label="步骤专家绑定">
          {parsedSteps.map((stepText, idx) => {
            const pickedRef = stepExperts[idx] ?? ''
            const pickedAlias = pickedRef !== '' ? expertAliasFor(pickedRef) : null
            return <li key={idx} className="matter-row">
              <span className="control-item-badge">{`步骤 ${String(idx + 1)}`}</span>
              {pickedAlias !== null
                ? <ExpertPortrait expertId={pickedRef} alias={pickedAlias} size={18} />
                : null}
              <small className="partition-row-note">{stepText}</small>
              <select aria-label={`步骤 ${String(idx + 1)} 负责专家`} value={pickedRef} disabled={busy}
                onChange={(event) => { const val = event.currentTarget.value; setStepExperts((prev) => ({ ...prev, [idx]: val })) }}>
                <option value="">自动安排</option>
                {EXPERT_REGISTRY.experts.map((expert) => <option key={expert.id} value={expert.id}>{`${expert.alias} · ${expert.title}`}</option>)}
                {customExperts.map((entry) => <option key={entry.expertId} value={entry.expertId}>{`${entry.name} · ${entry.role}（自建）`}</option>)}
              </select>
              {idx > 0
                ? <select aria-label={`步骤 ${String(idx + 1)} 执行顺序`} value={stepDeps[idx] ?? ''} disabled={busy}
                  onChange={(event) => { const val = event.currentTarget.value; setStepDeps((prev) => ({ ...prev, [idx]: val })) }}>
                  <option value="">{`接在步骤 ${String(idx)} 后面`}</option>
                  <option value="parallel">和前面一起并行</option>
                  {idx >= 2 ? <option value="all-prev">{`等前 ${String(idx)} 步全做完再开始`}</option> : null}
                  {Array.from({ length: idx }, (_, depIdx) => <option key={depIdx + 1} value={`dep:${String(depIdx + 1)}`}>{`等步骤 ${String(depIdx + 1)} 做完`}</option>)}
                </select>
                : null}
            </li>
          })}
        </ul>
        : null}
      <button type="button" className="primary-button" aria-label={editing ? '保存修改' : copy.experts.workflowSaveTitle}
        disabled={!canSave}
        onClick={() => {
          const resolvedSteps = parsedSteps.map((instruction, idx) => resolveStepExpert(instruction, idx))
          if (editingPlaybookRef !== null) {
            if (onUpdated === undefined) return
            setBusy(true); setNote('')
            void onUpdated({ playbookRef: editingPlaybookRef, name: name.trim(), steps: resolvedSteps }).then((code) => {
              setBusy(false)
              if (code === null) {
                setEditingPlaybookRef(null); setName(''); setSteps(''); setStepExperts({}); setStepDeps({})
                setNote('已更新协作流程。')
              } else {
                setNote(explainRefusal('更新流程没成功', code))
              }
            })
            return
          }
          if (onSaved === undefined) return
          setBusy(true); setNote('')
          void onSaved({ name: name.trim(), steps: resolvedSteps }).then((code) => {
            setBusy(false)
            if (code === null) { setNote('已保存。可以在「自动化」里选中它定时运行。'); setName(''); setSteps(''); setStepExperts({}); setStepDeps({}) }
            else setNote(explainRefusal('保存流程没成功', code))
          })
        }}>{editing ? '保存修改' : copy.experts.workflowSaveTitle}</button>
      {editing
        ? <button type="button" className="text-button" aria-label="取消编辑" disabled={busy}
          onClick={() => { setEditingPlaybookRef(null); setName(''); setSteps(''); setStepExperts({}); setStepDeps({}); setNote('') }}>取消编辑</button>
        : null}
      {!formWritable
        ? <p className="workspace-note" role="status">暂不能保存流程。</p>
        : null}
      {note !== '' ? <p className="workspace-note" role="status">{note}</p> : null}
      <p className="page-note">
        {playbooks === undefined
          ? copy.common.loading
          : playbooks.length === 0
            ? copy.experts.workflowEmpty
            : `已有 ${String(playbooks.length)} 个协作流程：${playbooks.map(book => book.name).join('、')}。`}
      </p>
      {playbooks !== undefined && playbooks.length > 0
        ? <ul className="workspace-list" aria-label="已保存协作流程列表">
          {playbooks.map((book) => {
            const uniqueExperts = [...new Set(book.steps.map((st) => st.expertRef).filter((ref): ref is string => ref !== null && ref !== ''))]
            return <li key={book.playbookRef} className="matter-row partition-row">
              <div className="partition-row-main">
                <strong>
                  {uniqueExperts.map((ref) => (
                    <ExpertPortrait key={ref} expertId={ref} alias={expertAliasFor(ref) ?? ref} size={18} />
                  ))}
                  {book.name}
                </strong>
                <small>{book.steps.map((st) => {
                  const alias = expertAliasFor(st.expertRef)
                  return `${st.ordinal}. ${alias !== null ? `[${alias}] ` : ''}${st.instruction}${formatDepsTag(st.ordinal, st.dependsOn)}`
                }).join(' → ')}</small>
              </div>
            <span className="control-item-badge">{`${String(book.steps.length)} 步`}</span>
            {onRunPlaybook !== undefined
              ? <button type="button" className="text-button" aria-label={`运行流程 ${book.name}`} disabled={busy}
                onClick={() => {
                  setBusy(true); setNote('')
                  void onRunPlaybook(book.playbookRef).then((code) => {
                    setBusy(false)
                    setNote(code === null ? `已开始运行「${book.name}」，结果会记在下方。` : explainRefusal('运行流程没成功', code))
                  })
                }}>立即运行</button>
              : null}
            {onUpdated !== undefined
              ? <button type="button" className="text-button" aria-label={`编辑流程 ${book.name}`} disabled={busy}
                onClick={() => {
                  setConfirmDeleteRef(null)
                  setEditingPlaybookRef(book.playbookRef)
                  setName(book.name)
                  setSteps(book.steps.map((st) => st.instruction).join('\n'))
                  const nextExperts: Record<number, string> = {}
                  const nextDeps: Record<number, string> = {}
                  book.steps.forEach((st, idx) => {
                    if (st.expertRef !== null && st.expertRef !== '') nextExperts[idx] = st.expertRef
                    const depVal = depsToSelectValue(idx, st.dependsOn)
                    if (depVal !== '') nextDeps[idx] = depVal
                  })
                  setStepExperts(nextExperts)
                  setStepDeps(nextDeps)
                  setNote('')
                }}>编辑</button>
              : null}
            {onDeleted !== undefined
              ? confirmDeleteRef === book.playbookRef
                ? <>
                  <button type="button" className="text-button" aria-label={`确认删除流程 ${book.name}`} disabled={busy}
                    onClick={() => {
                      setBusy(true); setNote('')
                      void onDeleted(book.playbookRef).then((code) => {
                        setBusy(false)
                        setConfirmDeleteRef(null)
                        if (code === null && editingPlaybookRef === book.playbookRef) {
                          setEditingPlaybookRef(null); setName(''); setSteps(''); setStepExperts({}); setStepDeps({})
                        }
                        setNote(code === null ? `已删除流程「${book.name}」。` : explainRefusal('删除流程没成功', code))
                      })
                    }}>确认删除</button>
                  <button type="button" className="text-button" aria-label={`取消删除流程 ${book.name}`} disabled={busy}
                    onClick={() => setConfirmDeleteRef(null)}>取消</button>
                </>
                : <button type="button" className="text-button" aria-label={`删除流程 ${book.name}`} disabled={busy}
                  onClick={() => setConfirmDeleteRef(book.playbookRef)}>删除</button>
              : null}
            </li>
          })}
        </ul>
        : null}
      {playbookRuns !== undefined && playbookRuns.length > 0
        ? <div aria-label="运行记录">
          <h3>最近运行记录</h3>
          <ul className="workspace-list" aria-label="流程运行记录列表">
            {playbookRuns.map((run) => <li key={run.runRef} className="matter-row partition-row">
              <div className="partition-row-main">
                <strong>{`${run.playbookName} · ${run.startedAt}`}</strong>
                <small>
                  {(run.steps ?? []).length === 0
                    ? `共 ${String(run.stepCount)} 步 · 未执行`
                    : (run.steps ?? []).map((st) => {
                      const alias = expertAliasFor(st.expertRef)
                      // ADR-0493 D12: an ack is shown as delivery, never as completion.
                      const ack = st.ackRef === undefined || st.ackRef === null ? '' : ` · 已投递 ${st.ackRef}`
                      const detail = st.outputRef !== null
                        ? ` · 产出 ${st.outputRef}`
                        : `${st.reason !== null ? ` · ${st.reason}` : ''}${ack}`
                      return `${String(st.ordinal)}. ${alias !== null ? `[${alias}] ` : ''}${st.instruction}${formatDepsTag(st.ordinal, st.dependsOn)}（${RUN_STEP_STATUS_LABEL[st.status]}${detail}）`
                    }).join(' → ')}
                </small>
              </div>
              <span className="control-item-badge">{`${String(run.stepCount)} 步`}</span>
            </li>)}
          </ul>
        </div>
        : null}
      {playbookRuns !== undefined && playbookRuns.length > 0
        ? <OrchestrationEvolutionSection runs={playbookRuns} />
        : null}
      {(() => {
        const hasRuns = playbookRuns !== undefined && playbookRuns.length > 0
        const hasBooks = playbooks !== undefined && playbooks.length > 0
        if (!hasRuns && !hasBooks) return null
        const targetOptions: {
          readonly id: string
          readonly playbookRef: string | null
          readonly label: string
          readonly steps: readonly SwimlaneStepNode[]
        }[] = [
          ...(playbookRuns ?? []).filter((r) => (r.steps ?? []).length > 0).map((r) => ({
            id: `run:${r.runRef}`,
            playbookRef: r.playbookRef,
            label: `运行记录：${r.playbookName}（${r.startedAt}）`,
            steps: (r.steps ?? []).map((st) => ({
              ordinal: st.ordinal,
              instruction: st.instruction,
              expertRef: st.expertRef,
              status: st.status,
              outputRef: st.outputRef,
              ...(st.ackRef === undefined ? {} : { ackRef: st.ackRef }),
              reason: st.reason,
              ...(st.dependsOn === undefined ? {} : { dependsOn: st.dependsOn }),
            })),
          })),
          ...(playbooks ?? []).map((b) => ({
            id: `book:${b.playbookRef}`,
            playbookRef: b.playbookRef,
            label: `协作流程：${b.name}`,
            steps: b.steps.map((st) => ({
              ordinal: st.ordinal,
              instruction: st.instruction,
              expertRef: st.expertRef,
              status: 'unrun' as const,
              outputRef: null,
              reason: null,
              ...(st.dependsOn === undefined ? {} : { dependsOn: st.dependsOn }),
            })),
          })),
        ]
        if (targetOptions.length === 0) return null
        const activeOption = targetOptions.find((o) => o.id === selectedCanvasTarget) ?? targetOptions[0]!
        const swimlane = buildSwimlaneLayout(activeOption.steps, customExperts)
        const defaultFocusStep = activeOption.steps.find((s) => s.status === 'running' || s.status === 'failed')
          ?? activeOption.steps[0]!
        const focusedStep = activeOption.steps.find((s) => s.ordinal === focusedStepOrdinal) ?? defaultFocusStep
        const focusedDeps = focusedStep.dependsOn ?? (focusedStep.ordinal > 1 ? [focusedStep.ordinal - 1] : [])
        const upstreamSteps = activeOption.steps.filter((s) => focusedDeps.includes(s.ordinal))
        const downstreamSteps = activeOption.steps.filter((s) => {
          const deps = s.dependsOn ?? (s.ordinal > 1 ? [s.ordinal - 1] : [])
          return deps.includes(focusedStep.ordinal)
        })
        const focusedExpertLabel = swimlane.lanes.find((l) => l.key === (focusedStep.expertRef ?? '__default__'))?.label ?? '默认通道'
        const targetPlaybook = (playbooks ?? []).find((b) => b.playbookRef === activeOption.playbookRef)
        const phaseCounts = ORCHESTRATION_PHASES.map((_, idx) => (
          activeOption.steps.filter((st) => classifyStepPhaseIndex(st, activeOption.steps.length) === idx).length
        ))
        return <div aria-label="协作流程图">
          <div className="partition-header">
            <h3>专家分工与步骤关系</h3>
            {targetOptions.length > 1
              ? <select aria-label="切换流程图" value={activeOption.id}
                onChange={(event) => { setSelectedCanvasTarget(event.currentTarget.value); setFocusedStepOrdinal(null) }}>
                {targetOptions.map((opt) => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
              </select>
              : null}
          </div>
          <div className="orch-phase-strip" aria-label="五阶段编排概览">
            {ORCHESTRATION_PHASES.map((phaseTitle, idx) => (
              <span key={phaseTitle} className="orch-phase-pill">
                <strong>{phaseTitle}</strong>
                <span>{`${String(phaseCounts[idx] ?? 0)} 步`}</span>
              </span>
            ))}
          </div>
          <div className="orch-legend">
            <span>已完成 / 运行中 / 失败 / 未执行 · 主色高亮 = 当前焦点步骤 · 估算按 credits 结算</span>
          </div>
          <div className="orch-swimlane-stage-grid" aria-label="横向专家泳道阶段卡">
            {swimlane.lanes.map((lane) => {
              const laneNodes = swimlane.nodes.filter((n) => (n.expertRef ?? '__default__') === lane.key)
              const primaryAlias = lane.label.split(' · ')[0] ?? lane.label
              const primaryTitle = lane.label.includes(' · ') ? lane.label.split(' · ').slice(1).join(' · ') : '协同通道'
              return (
                <div key={`stage-lane-${lane.key}`} className="orch-swimlane-row">
                  <div className="orch-lane-owner">
                    <ExpertPortrait expertId={lane.key} alias={primaryAlias} size={28} />
                    <div className="orch-lane-owner-text">
                      <strong>{primaryAlias}</strong>
                      <small>{primaryTitle}</small>
                    </div>
                  </div>
                  <div className="orch-stage-cards">
                    {laneNodes.map((node, nodeIdx) => {
                      const dotTone = node.status === 'succeeded' ? 'success'
                        : node.status === 'failed' ? 'danger'
                          : node.status === 'running' || node.status === 'skipped' ? 'warning' : 'neutral'
                      const focused = node.ordinal === focusedStep.ordinal
                      const estSec = `${String(node.ordinal * 4).padStart(2, '0')}.0s`
                      return (
                        <div key={`stage-card-${String(node.ordinal)}`} className="orch-stage-card-wrap" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                          {nodeIdx > 0 ? <span className="orch-stage-connector" aria-hidden="true" /> : null}
                          <button
                            type="button"
                            className="orch-stage-card"
                            data-focused={focused ? 'true' : 'false'}
                            onClick={() => setFocusedStepOrdinal(node.ordinal)}
                          >
                            <StatusDot tone={dotTone} />
                            <span>{`#${String(node.ordinal)} ${node.instruction.slice(0, 14)}`}</span>
                            <span className="orch-stage-card-meta tnum">{estSec}</span>
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="orch-canvas-layout">
            <svg viewBox={`0 0 ${String(swimlane.width)} ${String(swimlane.height)}`} role="img"
              aria-label={`分工流程图：${String(swimlane.lanes.length)} 位专家，${String(swimlane.nodes.length)} 个步骤`}>
              {swimlane.lanes.map((lane, idx) => {
                const y = idx * 76 + 12
                const avatarHref = resolveExpertAvatarUrl(lane.key, activeStyle)
                return <g key={lane.key} data-lane-key={lane.key}>
                  <rect x={0} y={y} width={swimlane.width} height={68} rx={8} fill="var(--sage-raised)" />
                  {avatarHref !== ''
                    ? <image href={avatarHref} x={10} y={y + 24} width={20} height={20} />
                    : null}
                  <text x={avatarHref !== '' ? 36 : 12} y={y + 38} fontSize={12} fontWeight={600} fill="var(--sage-ink)">{lane.label}</text>
                </g>
              })}
              {swimlane.edges.map(({ from, to }) => {
                const x1 = from.x + 176
                const y1 = from.y + 24
                const x2 = to.x
                const y2 = to.y + 24
                const cx = Math.round((x1 + x2) / 2)
                return <path key={`edge-${String(from.ordinal)}-${String(to.ordinal)}`}
                  d={`M ${String(x1)} ${String(y1)} C ${String(cx)} ${String(y1)}, ${String(cx)} ${String(y2)}, ${String(x2)} ${String(y2)}`}
                  fill="none" stroke="var(--sage-border)" strokeWidth={1.5} />
              })}
              {swimlane.nodes.map((node) => {
                const titleText = node.instruction.length > 10 ? `${node.instruction.slice(0, 10)}…` : node.instruction
                const statusText = RUN_STEP_STATUS_LABEL[node.status]
                const isFocused = node.ordinal === focusedStep.ordinal
                return <g
                  key={node.ordinal}
                  data-step-ordinal={node.ordinal}
                  data-step-status={node.status}
                  data-focused={isFocused ? 'true' : 'false'}
                  role="button"
                  tabIndex={0}
                  aria-label={`查看步骤 ${String(node.ordinal)}：${node.instruction}`}
                  onClick={() => setFocusedStepOrdinal(node.ordinal)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setFocusedStepOrdinal(node.ordinal)
                    }
                  }}
                >
                  <rect x={node.x} y={node.y} width={176} height={48} rx={8}
                    fill="var(--sage-surface)"
                    stroke={isFocused ? 'var(--sage-brand)' : 'var(--sage-border)'}
                    strokeWidth={isFocused ? 2 : 1.2} />
                  <text x={node.x + 10} y={node.y + 20} fontSize={12} fontWeight={600} fill="var(--sage-ink)">
                    {`#${String(node.ordinal)} ${titleText}`}
                  </text>
                  <text x={node.x + 10} y={node.y + 38} fontSize={11} fill="var(--sage-muted)">
                    {`${statusText}${node.outputRef !== null ? ` · ${node.outputRef}` : node.reason !== null ? ` · ${node.reason}` : ''}`}
                  </text>
                </g>
              })}
            </svg>
            <OrchestrationStepInspector
              step={focusedStep}
              totalSteps={activeOption.steps.length}
              expertLabel={focusedExpertLabel}
              upstreamSteps={upstreamSteps}
              downstreamSteps={downstreamSteps}
              onFocusOrdinal={setFocusedStepOrdinal}
              runBusy={busy}
              {...(targetPlaybook !== undefined && onRunPlaybook !== undefined ? {
                playbookName: targetPlaybook.name,
                onRunPlaybook: () => {
                  setBusy(true); setNote('')
                  void onRunPlaybook(targetPlaybook.playbookRef).then((code) => {
                    setBusy(false)
                    setNote(code === null ? `已开始运行「${targetPlaybook.name}」，结果会记在下方。` : explainRefusal('运行流程没成功', code))
                  })
                },
              } : {})}
            />
          </div>
        </div>
      })()}
    </section>
    <details className="matter-admin-details">
      <summary>协作流程使用说明</summary>
      <section className="usage-card" aria-label="使用说明">
        <h2>如何使用协作流程</h2>
        <ul className="style-matrix-list">
          <li>在新建任务里输入 @ 选定专家，可按该岗位方式开展分析。</li>
          <li>在上方把常用步骤存成协作流程，指定每位专家的先后或并行关系，随时运行并查看进展图。</li>
          <li>在「自动化」里选中保存好的协作流程，即可按小时或天自动定时运行。</li>
        </ul>
      </section>
    </details>
    <SubRunsPanel />
</section>
}

/** A10: the active session's subagent children. The route binds the active matter itself, so the
 *  panel is about "this conversation", not about one historic run. */
function SubRunsPanel(): ReactNode {
  const [read, setRead] = useState<DesktopSubRuns | null>(null)
  const [busy, setBusy] = useState(false)
  const load = async (): Promise<void> => {
    setBusy(true)
    try { setRead(await fetchSessionSubRuns()) } finally { setBusy(false) }
  }
  const LABEL: Record<string, string> = { running: '进行中', completed: '已完成', failed: '失败', unreadable: '读不到' }
  return <details className="workspace-note" aria-label="当前会话的子运行">
    <summary>当前会话的子运行</summary>
    <button type="button" className="text-button" aria-label="刷新子运行" disabled={busy} onClick={() => { void load() }}>
      {busy ? '正在读取…' : '读取子运行'}
    </button>
    {read === null ? <p className="page-note">读取后显示这次会话派出的子运行；没有子运行时也会明说。</p>
      : read.state === 'unavailable' ? <p className="page-note" role="status">{explainRefusal('读不到子运行', read.code, '这不代表没有子运行。')}</p>
        : read.subRuns.length === 0 ? <p className="page-note" role="status">这次会话还没有派出子运行。</p>
          : <ul className="workspace-list" aria-label="子运行列表">
            {read.subRuns.map((run) => <li key={run.sessionId} className="matter-row partition-row" data-sub-run-id={run.sessionId}>
              <span className="control-item-badge">{LABEL[run.state] ?? run.state}</span>
              <strong>{run.sessionId}</strong>
              <small className="page-note">{run.excerpt ?? '还没有输出摘要'}</small>
            </li>)}
          </ul>}
  </details>
}
