import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { LoginPage } from '../product/app/desktop/login-page.js'
import { SessionWorkflowIntakeCard } from '../product/app/desktop/session/session-workflow-intake-card.js'
import { createDevicePreferencesController } from '../product/app/desktop/settings/device-preferences.js'
import { createInstanceCredentialController } from '../product/app/desktop/settings/instance-credential.js'
import { OnboardingPage } from '../product/app/desktop/settings/onboarding-page.js'
import { createSettingsController } from '../product/app/desktop/settings/settings-controller.js'
import { ConfirmDialog } from '../product/app/desktop/ui/dialog.js'
import { FloatingToast } from '../product/app/desktop/ui/floating-toast.js'
import { DesktopLocaleProvider } from '../product/app/desktop/ui/i18n.js'
import { StartupSecurityGateModal } from '../product/app/desktop/ui/startup-security-gate-modal.js'
import { AtelierEmptyState } from '../product/app/desktop/ui/atelier-empty-state.js'
import { StatePanel } from '../product/app/desktop/ui/state-panel.js'
import type { HarnessScenarioId } from './url-state.js'

function M61OnboardingSurface(): ReactNode {
  const [settings] = useState(() => createSettingsController())
  const [preferences] = useState(() => createDevicePreferencesController())
  const [credential] = useState(() => createInstanceCredentialController())
  useEffect(() => { void preferences.refresh() }, [preferences])
  return (
    <DesktopLocaleProvider locale="zh">
      <OnboardingPage
        controller={settings}
        preferences={preferences}
        credential={credential}
        onFinished={() => undefined}
        onConfigureModels={() => undefined}
      />
    </DesktopLocaleProvider>
  )
}

function M61FirstDayEmptyMatrixSurface(): ReactNode {
  const [note, setNote] = useState<string | null>(null)
  return (
    <DesktopLocaleProvider locale="zh">
      <div className="sage-desktop first-run s83b-empty-matrix" data-m61-surface="s83b-empty-matrix">
        <header className="s83b-matrix-head">
          <h1>首日零数据空状态体系</h1>
          <p className="page-note">四类核心工作台统一采用线性图标、温和短句、单一行动钮与充裕留白，避免新用户首日看到空白页面。</p>
        </header>
        <div className="s83b-grid" aria-label="首日四宫格空状态">
          <div>
            <div className="s83b-quadrant-label">15 · 进行中</div>
            <AtelierEmptyState
              surfaceCode="15"
              compact
              icon="bolt"
              title="当前没有进行中的事项"
              description="交办的任务会在这里实时推进，关闭窗口仍会在后台运行。"
              actionLabel="发起第一个任务"
              actionAriaLabel="发起第一个任务"
              onAction={() => setNote('已准备发起第一个任务。')}
            />
          </div>
          <div>
            <div className="s83b-quadrant-label">48 · 收件</div>
            <AtelierEmptyState
              surfaceCode="48"
              compact
              icon="check"
              title="待办已全部清零"
              description="当前没有等你处理的事项，新的审批与外部消息会自动汇总到这里。"
              actionLabel="开始新任务"
              actionAriaLabel="开始新任务"
              onAction={() => setNote('已准备开始新任务。')}
            />
          </div>
          <div>
            <div className="s83b-quadrant-label">54 · 成果</div>
            <AtelierEmptyState
              surfaceCode="54"
              compact
              icon="file"
              title="还没有产物资产"
              description="任务产出的表格、合规报告与洞察文档会沉淀在这里。"
              actionLabel="体验示例工作流"
              actionAriaLabel="体验示例工作流"
              onAction={() => setNote('已准备体验示例工作流。')}
            />
          </div>
          <div>
            <div className="s83b-quadrant-label">57 · 自动化</div>
            <AtelierEmptyState
              surfaceCode="57"
              compact
              icon="clock"
              title="还没有自动化规则"
              description="将常用核查或交付成果存为定期规则，按计划静默运行。"
              actionLabel="创建第一条规则"
              actionAriaLabel="创建第一条规则"
              onAction={() => setNote('已准备创建第一条规则。')}
            />
          </div>
        </div>
        {note === null ? null : <p className="page-note" role="status">{note}</p>}
      </div>
    </DesktopLocaleProvider>
  )
}

function M61StatePanelMatrixSurface(): ReactNode {
  const [note, setNote] = useState<string | null>(null)
  return (
    <DesktopLocaleProvider locale="zh">
      <div className="sage-desktop first-run s83-matrix" data-m61-surface="s83-matrix">
        <main className="s83-matrix-main" aria-label="四类通用异常态">
          <header className="s83-matrix-head">
            <h1>四类通用异常态</h1>
            <p className="page-note">空状态、加载中、暂时不可用与无权限均以诚实文案区分呈现。</p>
          </header>
          <div className="s83-matrix-grid">
            <StatePanel
              tone="empty"
              icon="file"
              title="还没有可展示的内容"
              detail="当前工作区暂无历史任务或交付物，发起新任务后会显示在这里。"
              primary={{ label: '新建任务', onClick: () => setNote('已准备新建任务。') }}
            />
            <StatePanel
              tone="loading"
              icon="progress"
              title="正在读取本地数据"
              detail="请稍候，正在同步当前工作区与运行状态。"
            />
            <StatePanel
              tone="unavailable"
              icon="refresh"
              title="暂时无法读取"
              detail="本地服务响应中断，现有资料未改动；请重试或查看诊断信息。"
              reason="local-service-unavailable"
              primary={{ label: '重试', onClick: () => setNote('已发起重新读取。') }}
              secondary={{ label: '查看诊断', onClick: () => setNote('已切换至帮助与诊断入口。') }}
            />
            <StatePanel
              tone="denied"
              icon="info"
              title="当前账户没有访问权限"
              detail="该内容仅对授权成员开放，请联系管理员开通对应范围。"
              reason="scope-denied"
              primary={{ label: '返回首页', onClick: () => setNote('已返回首页。') }}
            />
          </div>
          <footer className="s83-matrix-footer" aria-label="异常处理与诊断指引">
            <p className="page-note">错误码只在「帮助与诊断」中展示，可前往设置导出脱敏诊断包</p>
            <div className="sg-row-actions">
              <button type="button" className="sg-button sg-button-secondary" onClick={() => setNote('已聚焦输入框。')}>聚焦输入框</button>
              <button type="button" className="text-button" onClick={() => setNote('已返回上一页。')}>返回</button>
            </div>
            {note !== null ? <p className="page-note" role="status">{note}</p> : null}
          </footer>
        </main>
      </div>
    </DesktopLocaleProvider>
  )
}

function M61ConfirmationPatternsSurface(): ReactNode {
  const [note, setNote] = useState<string | null>(null)
  const patterns: ReadonlyArray<{ readonly label: string; readonly desc: string; readonly actions: readonly [string, string]; readonly danger?: boolean }> = [
    { label: '1. 危险删除确认', desc: '不可逆删除连接或文件（上方弹窗）', actions: ['取消', '确认删除'], danger: true },
    { label: '2. 可逆归档撤销', desc: '右下浮动撤销条（5 秒窗口）', actions: ['知道了', '撤销'] },
    { label: '3. 超时与结果未知', desc: '写入超时未返回明确结果时提供双路核对', actions: ['停止后续', '核对结果'] },
    { label: '4. 连接访问管控', desc: '区分临时暂停与彻底移除连接', actions: ['暂停访问', '移除连接'], danger: true },
    { label: '5. 清空长期记忆', desc: '二次确认后执行清空并保留取消出口', actions: ['取消', '确认清空'], danger: true },
    { label: '6. 放弃未保存草稿', desc: '关闭表单前保护未保存编辑内容', actions: ['继续编辑', '放弃改动'] },
    { label: '7. 撤回待执行授权', desc: '撤回已签发但尚未执行的任务授权', actions: ['保留授权', '撤回授权'] },
    { label: '8. 取消运行并保留产物', desc: '停止后续步骤并保留已完成部分交付', actions: ['继续运行', '停止并保留'] },
  ]
  return (
    <div className="sage-desktop sage-wh-overlay-host" data-m61-surface="confirm-and-toast">
      <ConfirmDialog
        title="确认删除此连接？"
        message="删除后对应连接器配置将被移除，关联外部知识库会标记为已断连。"
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="danger"
        onConfirm={() => setNote('已确认删除连接。')}
        onCancel={() => setNote('已取消删除连接。')}
      />
      <section className="s82-pattern-sheet" aria-label="确认与撤销模式清单">
        <strong>8 类确认 / 撤销 / 超时核对模式</strong>
        <ul className="s82-pattern-list">
          {patterns.map((item) => (
            <li key={item.label} className="s82-pattern-item">
              <span><strong>{item.label}</strong> · {item.desc}</span>
              <span className="sg-row-actions">
                <button type="button" className="text-button" onClick={() => setNote(`${item.label}：${item.actions[0]}`)}>{item.actions[0]}</button>
                <button type="button" className={item.danger ? 'danger-button' : 'sg-button sg-button-secondary'} onClick={() => setNote(`${item.label}：${item.actions[1]}`)}>{item.actions[1]}</button>
              </span>
            </li>
          ))}
        </ul>
        {note !== null ? <p className="page-note" role="status">{note}</p> : null}
      </section>
      <FloatingToast
        tone="undo"
        message="已归档 1 项任务，可立即撤销。"
        actionLabel="撤销"
        autoDismissMs={0}
        onAction={() => setNote('已撤销归档。')}
        onDismiss={() => setNote('已关闭提示条。')}
      />
    </div>
  )
}

function M61WorkflowIntakePortal(): ReactNode {
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null)
  useEffect(() => {
    let attempts = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const findHost = (): void => {
      attempts += 1
      const host = document.querySelector<HTMLElement>('.sage-desktop .conversation, .sage-desktop .session-main')
      if (host !== null) {
        setMountNode(host)
        return
      }
      if (attempts < 25) timer = setTimeout(findHost, 40)
    }
    findHost()
    return () => { if (timer !== null) clearTimeout(timer) }
  }, [])

  if (mountNode === null) return null
  return createPortal(
    <div className="sage-wh-intake-portal" data-m61-surface="workflow-intake">
      <SessionWorkflowIntakeCard
        workflowTitle="商品内容合规预审"
        attachments={{
          state: 'read',
          items: [
            {
              itemId: 'att-m61-1',
              name: 'SYN0000101-main-01.jpg',
              bytes: 184320,
              stage: 'stored',
              sentBytes: 184320,
              code: null,
            },
            {
              itemId: 'att-m61-2',
              name: 'SYN0000101-scene-02.png',
              bytes: 296400,
              stage: 'stored',
              sentBytes: 296400,
              code: null,
            },
          ],
        }}
        estimateLabel="按已选 2 份图片与德站法规库生成报价"
        onPickAttachments={() => undefined}
        onSubmitIntake={() => undefined}
        onDismiss={() => undefined}
      />
    </div>,
    mountNode,
  )
}

/** Mount real production standalone/overlay components for Wave M6.1 web-harness screens
 *  without altering production shell logic. */
export function renderM61HarnessSurface(
  scenario: HarnessScenarioId,
  desktopElement: ReactNode,
): ReactNode {
  if (scenario === 'm61-01-login') {
    return (
      <DesktopLocaleProvider locale="zh">
        <LoginPage
          busy={false}
          notice={null}
          onLogin={() => undefined}
          onLocalByok={() => undefined}
          onTrial={() => undefined}
          trialAvailable={true}
        />
      </DesktopLocaleProvider>
    )
  }

  if (scenario === '01b-startup-gate') {
    return (
      <DesktopLocaleProvider locale="zh">
        <div className="sage-desktop product-window" data-desktop-read="blocked">
          <StartupSecurityGateModal
            code="non-empty-unbound-dir"
            rootPath="~/Library/Application Support/Sage"
            onConfirmBind={() => undefined}
            onPickEmptyDir={() => undefined}
            onExit={() => undefined}
          />
        </div>
      </DesktopLocaleProvider>
    )
  }

  if (scenario === 'm61-02-onboarding') {
    return <M61OnboardingSurface />
  }

  if (scenario === 'm61-83-state-panel-matrix') {
    return <M61StatePanelMatrixSurface />
  }

  if (scenario === '83b-first-day-empty') {
    return <M61FirstDayEmptyMatrixSurface />
  }

  if (scenario === 'm61-82-confirm-and-toast') {
    return (
      <>
        {desktopElement}
        <M61ConfirmationPatternsSurface />
      </>
    )
  }

  if (scenario === 'm61-a06b-workflow-intake' || scenario === 'm61-98-s5-dark-intake-1024') {
    return (
      <>
        {desktopElement}
        <M61WorkflowIntakePortal />
      </>
    )
  }

  return desktopElement
}
