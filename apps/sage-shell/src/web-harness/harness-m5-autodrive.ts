import type { HarnessScenarioId } from './url-state.js'

/** Schedule scenario-specific DOM navigation clicks for Wave M5 web-harness presets
 *  so each `?scenario=m5-*` URL lands directly on its target surface state. */
export function scheduleM5ScenarioAutoDrive(
  scenario: HarnessScenarioId,
  timers: Array<ReturnType<typeof setTimeout>>,
): boolean {
  const pollUntil = (stepFn: () => boolean, maxAttempts = 20): void => {
    let attempts = 0
    const tick = (): void => {
      attempts += 1
      if (stepFn() || attempts >= maxAttempts) return
      timers.push(setTimeout(tick, 40))
    }
    timers.push(setTimeout(tick, 40))
  }

  switch (scenario) {
    case 'm5-41-kb-graph':
      pollUntil(() => {
        const tab = document.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="知识图谱"]')
        if (tab === null) return false
        tab.click()
        return true
      })
      return true

    case 'm5-42-kb-auth-scope':
      pollUntil(() => {
        const tab = document.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="授权范围"]')
        if (tab === null) return false
        tab.click()
        return true
      })
      return true

    case 'm5-39b-kb-dualmode-5state':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="创建外部连接知识库"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm5-32b-wizard-step6-sandbox': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          const btn = document.querySelector<HTMLButtonElement>('button[aria-label="新建专家"]')
          if (btn === null) return false
          btn.click()
          step = 1
          return false
        }
        const stepBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
          .find((el) => el.textContent?.includes('测试验证') === true)
        if (stepBtn === undefined) return false
        stepBtn.click()
        return true
      })
      return true
    }

    case 'm5-33-expert-profile':
      pollUntil(() => {
        const btn = document.querySelector<HTMLButtonElement>('button[aria-label="查看律衡资料"]')
        if (btn === null) return false
        btn.click()
        return true
      })
      return true

    case 'm5-a14c-ext-refresh-failed':
      pollUntil(() => {
        if (document.querySelector('[data-extension-id="nexscope"]') === null) return false
        const refreshBtn = document.querySelector<HTMLButtonElement>('button[aria-label="刷新已安装项"]')
        if (refreshBtn === null) return false
        refreshBtn.click()
        return true
      })
      return true

    case 'm5-a16b-uninstall-impact': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          const cardBtn = document.querySelector<HTMLButtonElement>('[data-extension-id="nexscope"] button')
            ?? Array.from(document.querySelectorAll<HTMLButtonElement>('.extensions-page button'))
              .find((el) => el.textContent?.toLowerCase().includes('nexscope') === true)
          if (cardBtn === null || cardBtn === undefined) return false
          cardBtn.click()
          step = 1
          return false
        }
        const uninstallBtn = document.querySelector<HTMLButtonElement>('button[aria-label="卸载"]')
        if (uninstallBtn === null) return false
        uninstallBtn.click()
        return true
      })
      return true
    }

    case 'm5-a01p-market-prelaunch':
      pollUntil(() => {
        const tab = document.getElementById('extensions-management-tab-市场')
        if (!(tab instanceof HTMLElement)) return false
        tab.click()
        return true
      })
      return true

    case 'm5-a20b-market-install-toast': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          const tab = document.getElementById('extensions-management-tab-市场')
          if (!(tab instanceof HTMLElement)) return false
          tab.click()
          step = 1
          return false
        }
        const installBtn = document.querySelector<HTMLButtonElement>('button[aria-label="安装 BrowserSkill"]')
        if (installBtn === null || installBtn.disabled) return false
        installBtn.click()
        return true
      })
      return true
    }

    case 'm5-a21b-drawer-install-inline': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          const tab = document.getElementById('extensions-management-tab-市场')
          if (!(tab instanceof HTMLElement)) return false
          tab.click()
          step = 1
          return false
        }
        if (step === 1) {
          const openBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.extensions-page button'))
            .find((el) => el.getAttribute('aria-label') !== '安装 BrowserSkill' && (
              el.textContent?.includes('BrowserSkill') === true
              || el.getAttribute('aria-label')?.includes('BrowserSkill') === true
            ))
          if (openBtn === undefined) return false
          openBtn.click()
          step = 2
          return false
        }
        const drawerInstallBtn = document.querySelector<HTMLButtonElement>('button[aria-label="抽屉安装 BrowserSkill"]')
        if (drawerInstallBtn === null || drawerInstallBtn.disabled) return false
        drawerInstallBtn.click()
        return true
      }, 25)
      return true
    }

    case 'm5-54-empty-deliverables':
      pollUntil(() => {
        const tab = document.getElementById('matter-deliverable-tab-library')
        if (!(tab instanceof HTMLElement)) return false
        tab.click()
        return true
      })
      return true

    case 'm5-55-preview-relay': {
      let step = 0
      pollUntil(() => {
        if (step === 0) {
          const tab = document.getElementById('matter-deliverable-tab-library')
          if (!(tab instanceof HTMLElement)) return false
          tab.click()
          step = 1
          return false
        }
        const detailBtn = document.querySelector<HTMLButtonElement>('button[aria-label^="查看成果详情 "]')
        if (detailBtn === null) return false
        detailBtn.click()
        return true
      })
      return true
    }

    default:
      return false
  }
}
