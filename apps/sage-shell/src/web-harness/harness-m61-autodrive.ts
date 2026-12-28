import type { HarnessScenarioId } from './url-state.js'

/** Schedule scenario-specific DOM actions for Wave M6.1 web-harness presets so each screen
 *  lands directly on its exact target tab, drawer, popover, or modal state. */
export function scheduleM61ScenarioAutoDrive(
  scenario: HarnessScenarioId,
  timers: Array<ReturnType<typeof setTimeout>>,
): boolean {
  const pollUntil = (stepFn: () => boolean, maxAttempts = 25): void => {
    let attempts = 0
    const tick = (): void => {
      attempts += 1
      if (stepFn() || attempts >= maxAttempts) return
      timers.push(setTimeout(tick, 40))
    }
    timers.push(setTimeout(tick, 40))
  }

  const openWorkflowDrawer = (slug: string, copyConnect = false): void => {
    let step = 0
    pollUntil(() => {
      if (step === 0) {
        const btn = document.querySelector<HTMLButtonElement>(`.wf-card[data-workflow-slug="${slug}"] button[aria-label^="查看「"]`)
        if (btn === null) return false
        btn.click()
        step = 1
        return !copyConnect
      }
      const copyBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.wf-detail-drawer button'))
        .find((el) => el.textContent?.includes('接入其他 AI 工具') === true)
      if (copyBtn === undefined) return false
      copyBtn.click()
      return true
    })
  }

  const clickExtensionTab = (tabName: '市场' | '扩展包' | '连接器' | '技能'): boolean => {
    const tab = document.getElementById(`extensions-management-tab-${tabName}`)
    if (!(tab instanceof HTMLElement)) return false
    if (tab.getAttribute('aria-selected') !== 'true') tab.click()
    return true
  }

  switch (scenario) {
    case 'm61-04-home-templates':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button.welcome-templates-trigger')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm61-a04b-slash-and-advanced':
      pollUntil(() => {
        const ta = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')
        if (ta === null) return false
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
        setter?.call(ta, '/')
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        const adv = document.querySelector<HTMLButtonElement>('button[aria-label="高级设置：模型与上下文读数"]')
        if (adv !== null && adv.getAttribute('aria-expanded') !== 'true') adv.click()
        return document.querySelector('.composer-slash-menu') !== null
          && document.querySelector('.composer-advanced-popover') !== null
      })
      return true

    case 'm61-26-global-search':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('aside.product-sidebar button[aria-label="搜索"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm61-a09-appeal-modal':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="申诉这次交付"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm61-a01b-workflows-market':
      pollUntil(() => clickExtensionTab('市场'))
      return true

    case 'm61-a01c-wf-drawer-live':
    case 'm61-a02b-wf-drawer-expanded':
    case 'm61-98-e1-dark-wf-drawer':
      openWorkflowDrawer('user-sentiment-analysis', false)
      return true

    case 'm61-a02c-wf-drawer-copied':
      openWorkflowDrawer('user-sentiment-analysis', true)
      return true

    case 'm61-a02-wf-drawer-audit':
    case 'm61-a04-wf-drawer-1024':
      openWorkflowDrawer('industrial-content-audit', false)
      return true

    case 'm61-a03-wf-drawer-storyboard':
      openWorkflowDrawer('product-storyboard', false)
      return true

    case 'm61-16b-workspace-detail':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('[data-workspace-id="workspace:demo"] button[aria-label^="进入工作区 "]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm61-28-expert-teams':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="专家团队"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm61-32-new-expert-wizard':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="新建专家"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm61-56-automation-save-modal': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          const tab = document.getElementById('matter-deliverable-tab-library')
          if (!(tab instanceof HTMLElement)) return false
          tab.click()
          step = 1
          return false
        }
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label^="将成果沉淀为自动化 "]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true
    }

    case 'm61-58-automation-history':
      pollUntil(() => {
        const detailBtn = document.querySelector<HTMLButtonElement>('button[aria-label^="查看规则详情 "]')
        if (detailBtn !== null) {
          detailBtn.click()
          return true
        }
        const tab = document.getElementById('automation-view-tab-运行记录')
        if (!(tab instanceof HTMLElement)) return false
        tab.click()
        return true
      })
      return true

    case 'm61-a14-ext-plugins':
      pollUntil(() => clickExtensionTab('扩展包'))
      return true

    case 'm61-a15-ext-skills':
      pollUntil(() => clickExtensionTab('技能'))
      return true

    case 'm61-a16-ext-plugin-drawer':
    case 'm61-98-e2-dark-plugin-drawer': {
      pollUntil(() => {
        if (!clickExtensionTab('扩展包')) return false
        const cardBtn = document.querySelector<HTMLButtonElement>('[data-extension-id="nexscope"] button')
          ?? Array.from(document.querySelectorAll<HTMLButtonElement>('.extensions-page [data-extension-id] button'))
            .find((el) => el.closest('[data-extension-id]')?.getAttribute('data-extension-id') === 'nexscope')
        if (cardBtn === null || cardBtn === undefined) return false
        cardBtn.click()
        return true
      })
      return true
    }

    case 'm61-a17-ext-connectors':
      pollUntil(() => clickExtensionTab('连接器'))
      return true

    case 'm61-a18-ext-connector-drawer':
    case 'm61-98-e3-dark-connector-drawer': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          if (!clickExtensionTab('连接器')) return false
          step = 1
          return false
        }
        const btn = document.querySelector<HTMLButtonElement>('[data-extension-id="mcp-de-store"] button, [data-extension-id="amz-de-store"] button')
          ?? Array.from(document.querySelectorAll<HTMLButtonElement>('.extensions-page button'))
            .find((el) => el.textContent?.includes('Amazon 德国店铺') === true || el.getAttribute('aria-label')?.includes('amz-de-store') === true)
        if (btn === null || btn === undefined) return false
        btn.click()
        return true
      })
      return true
    }

    case 'm61-a18b-ext-connector-config': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          if (!clickExtensionTab('连接器')) return false
          step = 1
          return false
        }
        if (step === 1) {
          const btn = document.querySelector<HTMLButtonElement>('button[aria-label="添加连接"]')
          if (btn === null) return false
          btn.click()
          step = 2
          return false
        }
        return document.querySelector('.sg-mcp-v2') !== null
      })
      return true
    }

    case 'm61-a20-ext-market-plugins':
      pollUntil(() => clickExtensionTab('市场'))
      return true

    case 'm61-a21-ext-market-drawer': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          if (!clickExtensionTab('市场')) return false
          step = 1
          return false
        }
        const openBtn = document.querySelector<HTMLButtonElement>('button[aria-label="查看市场条目详情 BrowserSkill"], button[aria-label="查看 BrowserSkill 详情"]')
        if (openBtn === null) return false
        openBtn.click()
        return true
      }, 30)
      return true
    }

    case 'm61-45-ext-skill-drawer':
    case 'm61-98-e4-dark-skill-drawer': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          if (!clickExtensionTab('技能')) return false
          step = 1
          return false
        }
        const btn = document.querySelector<HTMLButtonElement>('.preset-skills .market-snapshot-card button')
          ?? document.querySelector<HTMLButtonElement>('.preset-skills article button')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true
    }

    case '65-topup-credits-modal':
      pollUntil(() => {
        if (document.querySelector('[role="dialog"]') !== null) return true
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="前往官网加购额度"]')
        if (btn === null || btn.disabled) return false
        btn.click()
        return document.querySelector('[role="dialog"]') !== null
      })
      return true

    case 'A10a-side-chat': {
      pollUntil(() => {
        if (document.querySelector('.sage-side-chat-drawer') !== null) return true
        const closedToggle = document.querySelector<HTMLButtonElement>('[data-rail="closed"] button.side-panel-toggle')
        if (closedToggle !== null) {
          closedToggle.click()
          return false
        }
        const threadTab = document.getElementById('artifact-rail-tab-thread')
        if (threadTab instanceof HTMLElement && threadTab.getAttribute('aria-selected') !== 'true') {
          threadTab.click()
          return false
        }
        const openBtn = document.querySelector<HTMLButtonElement>('button[aria-label="打开侧聊抽屉"]')
        if (openBtn === null) return false
        openBtn.click()
        return document.querySelector('.sage-side-chat-drawer') !== null
      }, 30)
      return true
    }

    case '48-48b-inbox-triage-and-channels':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="渠道接入"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'd85-70b-add-model-modal':
      pollUntil(() => {
        if (document.querySelector('[data-modal-70b="true"]') !== null) return true
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="添加模型"]')
        if (btn === null) return false
        btn.click()
        return document.querySelector('[data-modal-70b="true"]') !== null
      })
      return true

    case 'd85-69b-workspace-lockscreen':
      pollUntil(() => {
        if (document.querySelector('[data-workspace-lock="true"]') !== null) return true
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="立即锁定工作台"]')
        if (btn === null) return false
        btn.click()
        return document.querySelector('[data-workspace-lock="true"]') !== null
      })
      return true

    default:
      return false
  }
}
