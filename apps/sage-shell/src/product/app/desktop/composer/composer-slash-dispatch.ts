/**
 * Extracted slash-command expansion helper from `desktop-composer.tsx` so that file
 * stays comfortably under the `561L` Atelier craft ceiling.
 */
import {
  ALL_CROSS_BORDER_RELAY_STORIES,
  buildCrossBorderGoalConvergence,
  buildCrossBorderLoopSchedule,
  buildCrossBorderSpecContract,
  buildCrossBorderWakerFlow,
  CROSS_BORDER_RELAY_STORIES,
  distillCrossBorderMemoryDream,
  evaluateBetterHarnessAudit,
  evaluateCrossBorderTeamInsights,
  evaluateMatterOutcomeRubric,
  evaluateUltraReviewTriad,
  expandCommerceSlash,
  formatSlashCommandHelpMarkdown,
  optimizeCrossBorderPrompt,
  scanListingCompliance,
  type ExtendedRelayStoryId,
} from '../../../commerce/overseas-commerce-engine.js'
import { estimateSessionUsageLedger, evaluateModelRoutingMatrix } from '../../../models/relay-hub-engine.js'
import { createDesktopPlan } from '../session/plans.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { interceptKernelSlashCommand, type D97SlashKernelContext } from './composer-slash-commands.js'

export interface ComposerSlashDispatchContext {
  readonly matterRef: string | undefined
  readonly activeExpertTitle: string | undefined
  readonly workspaceRoot: string | undefined
  readonly observedArtifactCount: number
  readonly visibleAttachmentCount: number
  readonly acceptedPlanStepCount: number
  readonly hasPlanMode: boolean
  readonly changeDraft: (text: string) => void
  readonly pickMode: (mode: 'plan' | 'goal') => void
  readonly setNotice: (text: string) => void
  readonly onRefreshState: (() => void) | undefined
  readonly onInjectWorkspaceRules: () => Promise<void>
  readonly kernelCtx?: D97SlashKernelContext
}

export function dispatchComposerSlashCommand(raw: string, ctx: ComposerSlashDispatchContext): boolean {
  if (ctx.kernelCtx !== undefined) {
    const intercepted = interceptKernelSlashCommand(raw, {
      changeDraft: ctx.changeDraft,
      setNotice: ctx.setNotice,
      ...ctx.kernelCtx,
    })
    if (intercepted.handled) return true
  }
  const trimmed = raw.trim()
  if (trimmed === '/help') {
    ctx.changeDraft(formatSlashCommandHelpMarkdown())
    return true
  }
  if (trimmed === '/plan') {
    ctx.pickMode('plan')
    ctx.changeDraft('')
    return true
  }
  if (trimmed.startsWith('/spec')) {
    const topic = trimmed.slice('/spec'.length).trim()
    const spec = buildCrossBorderSpecContract(topic, ctx.activeExpertTitle)
    ctx.changeDraft(spec.specMarkdown)
    if (ctx.matterRef !== undefined) {
      void createDesktopPlan({ matterRef: ctx.matterRef, title: spec.specTitle, steps: [...spec.planSteps] }).then((res) => {
        if (res.kind === 'ok') {
          ctx.setNotice(`已创建四段式业务规格计划「${spec.specTitle}」（${res.planId}）。`)
          ctx.onRefreshState?.()
        } else {
          ctx.setNotice(res.kind === 'refused'
            ? `已生成执行方案草稿，${explainRefusal('保存计划没成功', res.code)}`
            : '已生成执行方案草稿，请在「协作流程」页确认是否保存成功。')
        }
      })
    }
    return true
  }
  if (trimmed.startsWith('/selfcheck') || trimmed.startsWith('/harness')) {
    const matchedPrefix = trimmed.startsWith('/selfcheck') ? '/selfcheck' : '/harness'
    const payload = trimmed.slice(matchedPrefix.length).trim() || '（先写下商品与成本数据，再做检查）'
    const realArtifactCount = ctx.observedArtifactCount > 0 ? ctx.observedArtifactCount : ctx.visibleAttachmentCount
    const realPlanSteps = ctx.acceptedPlanStepCount > 0 ? ctx.acceptedPlanStepCount : (ctx.hasPlanMode ? 3 : 0)
    const h = evaluateBetterHarnessAudit({ text: payload, hasWorkspace: Boolean(ctx.workspaceRoot), artifactCount: realArtifactCount, planStepCount: realPlanSteps })
    ctx.changeDraft(`【方案可靠度自检】总分 ${String(h.score)}/100（等级：${h.grade}）。\n${payload}`)
    return true
  }
  if (trimmed.startsWith('/margin') || trimmed.startsWith('/shipping')) {
    ctx.changeDraft(expandCommerceSlash(trimmed) ?? '')
    return true
  }
  if (trimmed.startsWith('/compliance')) {
    const sample = trimmed.slice('/compliance'.length).trim()
    if (sample === '') {
      ctx.changeDraft('【欧美站点 Listing 合规扫描】请紧跟 `/compliance` 粘贴真实 Listing 标题或五点描述，再执行合规检测。')
      return true
    }
    const c = scanListingCompliance(sample)
    ctx.changeDraft(`【欧美站点 Listing 合规扫描】${c.summary}${c.hits.length > 0 ? ` 命中项：${c.hits.map((h) => `${h.term} -> 建议改为 ${h.replacement}`).join('；')}。` : ''}`)
    return true
  }
  if (trimmed.startsWith('/quote')) {
    ctx.changeDraft(expandCommerceSlash(trimmed) ?? '')
    return true
  }
  if (trimmed.startsWith('/relay')) {
    const digit = trimmed.slice('/relay'.length).match(/[1-6]/u)?.[0] ?? '1'
    const storyKey = `story-0${digit}` as ExtendedRelayStoryId
    const story = ALL_CROSS_BORDER_RELAY_STORIES[storyKey] ?? CROSS_BORDER_RELAY_STORIES['story-01']
    ctx.changeDraft(story.handoffPrompt)
    if (ctx.matterRef !== undefined) {
      void createDesktopPlan({ matterRef: ctx.matterRef, title: story.title, steps: [...story.planSteps] }).then((res) => {
        if (res.kind === 'ok') {
          ctx.setNotice(`已启动多专家接力「${story.title}」（${res.planId}，接力链：${story.expertChain.join(' -> ')}）。`)
          ctx.onRefreshState?.()
        } else {
          ctx.setNotice(res.kind === 'refused'
            ? `已加载接力模板「${story.title}」，${explainRefusal('计划写入未生效', res.code)}`
            : `已加载接力模板「${story.title}」，计划写入结果未知——请在编排页核对。`)
        }
      })
    }
    return true
  }
  if (trimmed.startsWith('/outcome')) {
    const payload = trimmed.slice('/outcome'.length).trim() || '（当前未提供交付物与核算参数，请补充后再执行五类验收）'
    const realArtifactCount = ctx.observedArtifactCount > 0 ? ctx.observedArtifactCount : ctx.visibleAttachmentCount
    const realPlanSteps = ctx.acceptedPlanStepCount > 0 ? ctx.acceptedPlanStepCount : (ctx.hasPlanMode ? 3 : 0)
    const rub = evaluateMatterOutcomeRubric({ text: payload, artifactCount: realArtifactCount, planStepCount: realPlanSteps })
    ctx.changeDraft(`【Outcome 5 类确定性交付验收】通过 ${String(rub.passedCount)}/5 项（状态：${rub.overallStatus}）。\n${payload}`)
    return true
  }
  if (trimmed.startsWith('/optimize')) {
    const payload = trimmed.slice('/optimize'.length).trim()
    ctx.changeDraft(optimizeCrossBorderPrompt(payload, ctx.activeExpertTitle))
    return true
  }
  if (trimmed.startsWith('/rules')) {
    void ctx.onInjectWorkspaceRules()
    return true
  }
  if (trimmed.startsWith('/review')) {
    const payload = trimmed.slice('/review'.length).trim() || '（当前未提供待评审 Listing 或业务方案文本，请补充后再评审）'
    const rev = evaluateUltraReviewTriad({ text: payload })
    ctx.changeDraft(`【三视角交叉复核】当前裁决：${rev.verdict}（通过 ${String(rev.passedLenses)}/3 视角）。\n${payload}`)
    return true
  }
  if (trimmed.startsWith('/dream')) {
    const payload = trimmed.slice('/dream'.length).trim()
    if (payload === '') {
      ctx.changeDraft('【长期记忆归纳与知识卡片提炼】请在 `/dream` 后粘贴需要蒸馏沉淀的真实分析或定价复盘文本。')
      return true
    }
    const dream = distillCrossBorderMemoryDream({ text: payload })
    ctx.changeDraft(dream.dreamSummaryMarkdown)
    return true
  }
  if (trimmed.startsWith('/goal')) {
    const payload = trimmed.slice('/goal'.length).trim()
    const g = buildCrossBorderGoalConvergence(payload)
    ctx.pickMode('goal')
    ctx.changeDraft(g.goalMarkdown)
    if (ctx.matterRef !== undefined) {
      void createDesktopPlan({ matterRef: ctx.matterRef, title: g.goalTitle, steps: [...g.planSteps] }).then((res) => {
        if (res.kind === 'ok') {
          ctx.setNotice(`已启动 Goal 目标收敛计划「${g.goalTitle}」（${res.planId}，maxRounds=${String(g.maxRounds)}）。`)
          ctx.onRefreshState?.()
        }
      })
    }
    return true
  }
  if (trimmed.startsWith('/loop')) {
    const l = buildCrossBorderLoopSchedule(trimmed)
    ctx.changeDraft(l.loopMarkdown)
    return true
  }
  if (trimmed.startsWith('/flow')) {
    const wf = buildCrossBorderWakerFlow(trimmed)
    ctx.changeDraft(wf.flowMarkdown)
    if (ctx.matterRef !== undefined) {
      void createDesktopPlan({ matterRef: ctx.matterRef, title: wf.flowTitle, steps: [...wf.planSteps] }).then((res) => {
        if (res.kind === 'ok') {
          ctx.setNotice(`已创建跨境七步业务流计划「${wf.flowTitle}」（${res.planId}）。`)
          ctx.onRefreshState?.()
        }
      })
    }
    return true
  }
  if (trimmed.startsWith('/insights')) {
    const ins = evaluateCrossBorderTeamInsights({ text: trimmed.slice('/insights'.length).trim() })
    ctx.changeDraft(ins.insightsMarkdown)
    return true
  }
  if (trimmed.startsWith('/usage')) {
    const u = estimateSessionUsageLedger({ text: trimmed.slice('/usage'.length).trim() })
    ctx.changeDraft(u.usageMarkdown)
    return true
  }
  if (trimmed.startsWith('/model')) {
    const mr = evaluateModelRoutingMatrix(trimmed)
    ctx.changeDraft(mr.routingMarkdown)
    return true
  }
  return false
}
