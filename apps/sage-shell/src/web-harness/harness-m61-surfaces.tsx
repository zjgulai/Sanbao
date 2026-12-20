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
import { StatePanel } from '../product/app/desktop/ui/state-panel.js'
import type { HarnessScenarioId } from './url-state.js'

function M61OnboardingSurface(): ReactNode {
  const [settings] = useState(() => createSettingsController())
  const [preferences] = useState(() => createDevicePreferencesController())
  const [credential] = useState(() => createInstanceCredentialController())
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

function M61StatePanelMatrixSurface(): ReactNode {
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
              primary={{ label: '新建任务', onClick: () => undefined }}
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
              primary={{ label: '重试', onClick: () => undefined }}
              secondary={{ label: '查看诊断', onClick: () => undefined }}
            />
            <StatePanel
              tone="denied"
              icon="info"
              title="当前账户没有访问权限"
              detail="该内容仅对授权成员开放，请联系管理员开通对应范围。"
              reason="scope-denied"
              primary={{ label: '返回首页', onClick: () => undefined }}
            />
          </div>
        </main>
      </div>
    </DesktopLocaleProvider>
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

  if (scenario === 'm61-82-confirm-and-toast') {
    return (
      <>
        {desktopElement}
        <div className="sage-desktop sage-wh-overlay-host" data-m61-surface="confirm-and-toast">
          <ConfirmDialog
            title="确认删除此连接？"
            message="删除后对应连接器配置将被移除，关联外部知识库会标记为已断连。"
            confirmLabel="确认删除"
            cancelLabel="取消"
            variant="danger"
            onConfirm={() => undefined}
            onCancel={() => undefined}
          />
          <FloatingToast
            tone="undo"
            message="已归档 1 项任务，可立即撤销。"
            actionLabel="撤销"
            autoDismissMs={0}
            onAction={() => undefined}
            onDismiss={() => undefined}
          />
        </div>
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
