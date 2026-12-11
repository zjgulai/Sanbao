import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

import { WorkflowsPane } from '../src/product/app/desktop/extensions/workflows-pane.js'

/**
 * T-W1-01 negative controls (ADR-0653 D2 / ADR-0652 D2).
 *
 * The 工作流 page ships its shell only. What must hold: it never renders a fabricated catalogue,
 * the machine reason stays in `data-reason`, the A01 distinction (已启用/已保存 ≠ 运行已验证)
 * survives on the page, and the running-instance handoff points at 进行中.
 */
describe('WorkflowsPane：诚实不可用态，不 mock 成功', () => {
  it('目录未接入时渲染不可用态，机器码进 data-reason', () => {
    const html = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unwired" />)
    expect(html).toContain('data-reason="workflow-catalogue-unwired"')
    expect(html).toContain('工作流目录尚未接入')
    expect(html).toContain('role="status"')
  })

  it('读不到目录时说明「这不代表没有工作流」', () => {
    const html = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unreachable" />)
    expect(html).toContain('data-reason="workflow-catalogue-unreachable"')
    expect(html).toContain('这不代表没有工作流')
  })

  it('未给 reason 时不渲染不可用态（未尝试读取 ≠ 读失败）', () => {
    const html = renderToStaticMarkup(<WorkflowsPane />)
    expect(html).not.toContain('data-reason=')
    expect(html).not.toContain('empty-card')
  })

  it('绝不渲染伪造的目录条目', () => {
    const html = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unwired" />)
    // A01 的 5 条市场工作流本轮一条都不许出现。
    for (const title of ['工业级内容审核', '商品分镜', '外部数据采集', '广告诊断', '爆款复刻']) {
      expect(html).not.toContain(title)
    }
    expect(html).not.toContain('已上架')
    expect(html).not.toContain('免费试用')
  })

  it('保留 A01 的状态区分：已启用/已保存 ≠ 运行已验证', () => {
    const html = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unwired" />)
    expect(html).toContain('“已启用 / 已保存”不等于“运行已验证”')
    expect(html).toContain('仅在各自详情中执行验证与授权')
  })

  it('副标题说明运行中实例在「进行中」追踪', () => {
    const html = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unwired" />)
    expect(html).toContain('运行中的实例可在「进行中」追踪')
  })

  it('未提供 onRefresh 时刷新按钮禁用', () => {
    const html = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unwired" />)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*刷新/s)
  })

  it('提供 onOpenInProgress 时渲染「去进行中」入口', () => {
    const withHandoff = renderToStaticMarkup(
      <WorkflowsPane unavailableReason="workflow-catalogue-unwired" onOpenInProgress={() => {}} />,
    )
    expect(withHandoff).toContain('去进行中')
    const without = renderToStaticMarkup(<WorkflowsPane unavailableReason="workflow-catalogue-unwired" />)
    expect(without).not.toContain('去进行中')
  })
})
