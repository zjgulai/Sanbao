import type { Page } from '../product/app/desktop/desktop-home-content.js'
import {
  STITCH_V2_APP_SCREENS,
  type StitchV2AppScreenMeta,
  type StitchV2LandmarkKind,
} from './stitch-v2-screen-states.js'
import type { HarnessScenarioId } from './url-state.js'

export { STITCH_V2_APP_SCREENS }
export type { StitchV2AppScreenMeta, StitchV2LandmarkKind }

declare const __SAGE_HARNESS_BUNDLED_BASELINES__: boolean | undefined

interface GlobalWithStitchV2PngFlag {
  readonly __SAGE_STITCH_V2_PNG_ENABLED__?: boolean
}

const BY_SCREEN_ID = new Map<string, StitchV2AppScreenMeta>(STITCH_V2_APP_SCREENS.map((s) => [s.screenId, s]))
const BY_CODE_LOWER = new Map<string, StitchV2AppScreenMeta>(STITCH_V2_APP_SCREENS.map((s) => [s.code.toLowerCase(), s]))

const PRIMARY_PAGE_CODE: Readonly<Record<Page, string>> = {
  '新任务': 'a07',
  '收件': '48',
  '进行中': '15',
  '成果': '54',
  '全部任务': '15b',
  '工作流': 'a01',
  '工作区': '16',
  '专家': '27',
  '知识中心': '39',
  '自动化': '57',
  '扩展': 'a14',
  '通知中心': '61',
  '用量与账单': 'a13',
  '账号与设置': '68',
  '编排视图': '21',
  '搜索': '26',
  '协作': '33',
  '专家团队': '28',
  '专家协作网络': '33',
  '新建专家': '32',
}

export function areStitchBaselinesAvailable(): boolean {
  if (typeof __SAGE_HARNESS_BUNDLED_BASELINES__ !== 'undefined' && __SAGE_HARNESS_BUNDLED_BASELINES__ === true) {
    return true
  }
  return (globalThis as unknown as GlobalWithStitchV2PngFlag).__SAGE_STITCH_V2_PNG_ENABLED__ === true
}

export function findStitchV2ScreenByRef(refScreen: string): StitchV2AppScreenMeta | null {
  const trimmed = refScreen.trim()
  if (trimmed === '') return null
  return BY_SCREEN_ID.get(trimmed) ?? BY_CODE_LOWER.get(trimmed.toLowerCase()) ?? null
}

export function resolveStitchV2Screen(
  scenario: HarnessScenarioId,
  page: Page,
  refScreen = '',
): { readonly screen: StitchV2AppScreenMeta; readonly autoMatched: boolean } {
  const explicit = findStitchV2ScreenByRef(refScreen)
  if (explicit !== null) return { screen: explicit, autoMatched: false }
  const rawToken = (/^([0-9a-z]+)/iu.exec(scenario)?.[1] ?? '').toLowerCase()
  const token = /^s\d+$/u.test(rawToken) ? rawToken.slice(1) : rawToken
  const byToken = BY_CODE_LOWER.get(token)
  if (byToken !== undefined && byToken.appPage === page) return { screen: byToken, autoMatched: true }
  if (scenario === 'streaming-chat') {
    const primary = BY_CODE_LOWER.get(PRIMARY_PAGE_CODE[page])
    if (primary !== undefined) return { screen: primary, autoMatched: true }
  }
  const exactPair = STITCH_V2_APP_SCREENS.find((item) => item.harnessScenario === scenario && item.appPage === page)
  if (exactPair !== undefined) return { screen: exactPair, autoMatched: true }
  const byPage = BY_CODE_LOWER.get(PRIMARY_PAGE_CODE[page]) ?? STITCH_V2_APP_SCREENS.find((item) => item.appPage === page)
  return { screen: byPage ?? STITCH_V2_APP_SCREENS[0]!, autoMatched: true }
}
