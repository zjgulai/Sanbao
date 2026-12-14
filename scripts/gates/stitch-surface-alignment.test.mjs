/**
 * `stitch-surface-alignment.mjs` 的反向自测。
 *
 * 本项守的是「期望值不从实现生成」。所以最要紧的用例是：一份与契约**完全一致**的实现必须绿，
 * 而只改一个地方——多一个侧栏行、多一枚 chip、Page 联合多一个值、契约里混进一个 stitchHits≠0 的
 * shell 禁止词、契约文件消失——都必须红。只会判绿的判据与没有判据一样（P-02）。
 *
 * 2026-12-12（ADR-0653 D4）：`forbidden` 按 `kind` 分两类自洽——`shell` 词的 stitchHits 必须为 0，
 * `page-union` 词的 stitchHits 记录业务文案出现数、不参与判红。本自测覆盖两种口径。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CONTRACT_REL_PATH,
  checkStitchSurfaceAlignment,
  extractNavigationEntries,
  extractNavigationLabels,
  extractPageUnion,
  stripComments,
} from './stitch-surface-alignment.mjs'

const SIDEBAR = 'apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx'
const HOME = 'apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx'
const COMPOSER = 'apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx'
const PAGE = 'apps/sage-shell/src/product/app/desktop/page.tsx'

function contract(overrides = {}) {
  return {
    sidebar: {
      brandRow: ['新任务'],
      navigation: ['搜索', '工作流', '进行中', '收件', '成果', '专家', '知识中心', '扩展', '自动化'],
      groups: [
        { label: '工作', items: ['工作流', '进行中', '收件', '成果'] },
        { label: '资源', items: ['专家', '知识中心', '扩展', '自动化'] },
      ],
      belowDivider: ['工作区', '全部任务'],
    },
    forbidden: [
      { token: '编程', kind: 'shell', stitchHits: 0, decision: 'D4' },
      { token: "'通用'", kind: 'page-union', stitchHits: 13, decision: 'Q1-A' },
      { token: "'运行模式'", kind: 'page-union', stitchHits: 0, decision: 'D3' },
      { token: '工作区待接入', kind: 'shell', stitchHits: 0, decision: 'Q3-A' },
    ],
    requiredHomeTokens: [{ token: '试试这些', frame: '03', stitchHits: 1 }],
    shellFiles: [SIDEBAR, HOME, COMPOSER, PAGE],
    pageUnionFile: HOME,
    sweepPages: [],
    ...overrides,
  }
}

const GOOD_SIDEBAR = `
const navigation = [
  { label: '搜索', icon: 'search', group: null },
  { label: '工作流', icon: 'workflow', group: 'work' },
  { label: '进行中', icon: 'progress', group: 'work' },
  { label: '收件', icon: 'bell', group: 'work' },
  { label: '成果', icon: 'check', group: 'work' },
  { label: '专家', icon: 'expert', group: 'resources' },
  { label: '知识中心', icon: 'book', group: 'resources' },
  { label: '扩展', icon: 'puzzle', group: 'resources' },
  { label: '自动化', icon: 'clock', group: 'resources' },
] as const
export function Sidebar() {
  // 旧注释可以提到 运行模式 与 工作区待接入，注释不是渲染
  return <nav>
    <button aria-label="新任务">新任务</button>
    <SidebarNavGroups items={[]} activeLabel="新任务" onSelect={() => {}} />
    <div className="sidebar-label">工作区<button aria-label="全部任务">全部任务</button></div>
  </nav>
}
`
const GOOD_HOME = `
export type Page = '新任务' | '搜索' | '工作流' | '工作区' | '专家' | '知识中心' | '扩展' | '账号与设置' | '收件' | '进行中' | '成果' | '全部任务'
export type Other = string
export function HomeContent() { return <section><h2>试试这些</h2></section> }
`
const GOOD_COMPOSER = `export function Composer() { return <div className="composer" /> }`
const GOOD_PAGE = `export function DesktopPage() { return <main /> }`

function fs(files) {
  return (rel) => files[rel]
}

function good(extra = {}) {
  return {
    [CONTRACT_REL_PATH]: JSON.stringify(contract()),
    [SIDEBAR]: GOOD_SIDEBAR,
    [HOME]: GOOD_HOME,
    [COMPOSER]: GOOD_COMPOSER,
    [PAGE]: GOOD_PAGE,
    ...extra,
  }
}

test('与契约一致的实现判绿，并报出分母', () => {
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(good()) })
  assert.equal(result.passed, true, result.violations.join('\n'))
  assert.match(result.note, /导航 9 项定序一致/)
  assert.match(result.note, /2 个壳层禁止词 0 出现/)
  assert.match(result.note, /2 个 Page 联合禁止值未复辟/)
})

test('侧栏多出 mode-tabs（编程）必须判红', () => {
  const files = good({ [SIDEBAR]: GOOD_SIDEBAR.replace('<nav>', `<nav><div className="mode-tabs"><button>编程</button></div>`) })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('禁止词「编程」') && v.includes(SIDEBAR)))
})

test('kind: page-union 词不扫壳层源码（业务文案合法出现）', () => {
  // 「通用」在 Stitch 原型里是合法业务文案（平台通用），只禁 Page 联合成员，不扫源码。
  const files = good({ [SIDEBAR]: GOOD_SIDEBAR.replace('<nav>', '<nav><span>平台通用</span>') })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, true, result.violations.join('\n'))
})

test('kind: page-union 词的 stitchHits 不参与自洽判红', () => {
  const bad = contract()
  bad.forbidden = bad.forbidden.map((item) => item.kind === 'page-union' ? { ...item, stitchHits: 999 } : item)
  const files = good({ [CONTRACT_REL_PATH]: JSON.stringify(bad) })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, true, result.violations.join('\n'))
})

test('composer 多一枚「工作区待接入」chip 必须判红，且点名文件与行号', () => {
  const files = good({ [COMPOSER]: `export function Composer() {\n  return <div>{title ?? '工作区待接入'}</div>\n}` })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('禁止词「工作区待接入」') && v.includes(`${COMPOSER}:2`)))
})

test('禁止词只出现在注释里不判红', () => {
  const files = good({ [PAGE]: `/* 曾经有 工作区待接入 与 '运行模式' */\n// 编程 模式已退役\nexport function DesktopPage() { return <main /> }` })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, true, result.violations.join('\n'))
})

test('Page 联合仍含禁止值必须判红', () => {
  const files = good({ [HOME]: GOOD_HOME.replace("'新任务' |", "'新任务' | '运行模式' |") })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('Page 联合仍含禁止值「运行模式」')))
})

test('侧栏定序与契约不同必须判红（顺序也算）', () => {
  const files = good({
    [SIDEBAR]: GOOD_SIDEBAR.replace(
      "{ label: '搜索', icon: 'search', group: null },\n  { label: '工作流', icon: 'workflow', group: 'work' },",
      "{ label: '工作流', icon: 'workflow', group: 'work' },\n  { label: '搜索', icon: 'search', group: null },",
    ),
  })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('侧栏导航定序与契约不一致')))
})

test('侧栏分组归属错位或缺失 group 必须判红', () => {
  const wrongGroup = good({
    [SIDEBAR]: GOOD_SIDEBAR.replace(
      "{ label: '进行中', icon: 'progress', group: 'work' }",
      "{ label: '进行中', icon: 'progress', group: 'resources' }",
    ),
  })
  const wrongRes = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(wrongGroup) })
  assert.equal(wrongRes.passed, false)
  assert.ok(wrongRes.violations.some((v) => v.includes('侧栏分组归属与契约不一致')))

  const missingGroup = good({
    [SIDEBAR]: GOOD_SIDEBAR.replace(
      "{ label: '收件', icon: 'bell', group: 'work' }",
      "{ label: '收件', icon: 'bell' }",
    ),
  })
  const missingRes = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(missingGroup) })
  assert.equal(missingRes.passed, false)
  assert.ok(missingRes.violations.some((v) => v.includes('缺少 group 声明：收件')))

  const flatMount = good({
    [SIDEBAR]: GOOD_SIDEBAR.replace('<SidebarNavGroups', '<div data-flat'),
  })
  const flatRes = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(flatMount) })
  assert.equal(flatRes.passed, false)
  assert.ok(flatRes.violations.some((v) => v.includes('未挂载 SidebarNavGroups')))
})

test('belowDivider 与 navigation 重复入口必须判红', () => {
  const bad = contract()
  bad.sidebar.belowDivider = ['进行中', '工作区', '全部任务']
  const files = good({ [CONTRACT_REL_PATH]: JSON.stringify(bad) })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('存在重复入口「进行中」')))
})

test('侧栏缺契约要求的入口必须判红', () => {
  const files = good({ [SIDEBAR]: GOOD_SIDEBAR.replace('<button aria-label="全部任务">全部任务</button>', '') })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('缺少契约要求的入口「全部任务」')))
})

test('首页缺必备词必须判红', () => {
  const files = good({ [HOME]: GOOD_HOME.replace('试试这些', '从这里开始') })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('首页缺少契约要求的文字「试试这些」')))
})

test('契约里混进 stitchHits≠0 的 shell 禁止词必须判红（契约自洽）', () => {
  const bad = contract()
  bad.forbidden.push({ token: '搜索', kind: 'shell', stitchHits: 106, decision: '误登记' })
  const files = good({ [CONTRACT_REL_PATH]: JSON.stringify(bad) })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('契约自相矛盾') && v.includes('搜索')))
})

test('契约文件消失必须判红而不是报通过', () => {
  const files = good()
  delete files[CONTRACT_REL_PATH]
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('契约读不到')))
})

test('壳层文件读不到必须判红', () => {
  const files = good()
  delete files[COMPOSER]
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('壳层文件读不到') && v.includes(COMPOSER)))
})

test('navigation 常量找不到必须判红而不是静默跳过', () => {
  const files = good({ [SIDEBAR]: GOOD_SIDEBAR.replace('const navigation', 'const navRows') })
  const result = checkStitchSurfaceAlignment({ repoRoot: '/x', readFile: fs(files) })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('找不到 `const navigation')))
})

test('辅助函数：注释剥离、导航抽取、Page 抽取', () => {
  assert.equal(stripComments("a // b\n/* c */ d 'https://x' // e").replace(/\s+/g, ' ').trim(), "a d 'https://x'")
  assert.deepEqual(extractNavigationLabels(GOOD_SIDEBAR), ['搜索', '工作流', '进行中', '收件', '成果', '专家', '知识中心', '扩展', '自动化'])
  assert.deepEqual(extractNavigationEntries(GOOD_SIDEBAR)?.slice(0, 3), [
    { label: '搜索', group: null },
    { label: '工作流', group: 'work' },
    { label: '进行中', group: 'work' },
  ])
  assert.deepEqual(extractPageUnion(GOOD_HOME).slice(0, 3), ['新任务', '搜索', '工作流'])
  assert.equal(extractPageUnion('const x = 1'), undefined)
})

test('ADR-0631：sanbao_ui 已退役文件或耦合词回流必须判红', () => {
  const withDecoupling = contract({
    runtimeDecoupling: {
      forbiddenFiles: ['vendor/sanbao-prototype.pin'],
      scannedFiles: ['apps/sage-shell/src/main/index.ts'],
      forbiddenTokens: ['SANBAO_SCHEME_REGISTRATION'],
    },
  })
  const cleanRes = checkStitchSurfaceAlignment({
    repoRoot: '/x',
    readFile: fs(good({
      [CONTRACT_REL_PATH]: JSON.stringify(withDecoupling),
      'apps/sage-shell/src/main/index.ts': 'export const SCHEME = "dsh-app"\n',
    })),
  })
  assert.equal(cleanRes.passed, true, cleanRes.violations.join('\n'))

  const pinBack = checkStitchSurfaceAlignment({
    repoRoot: '/x',
    readFile: fs(good({
      [CONTRACT_REL_PATH]: JSON.stringify(withDecoupling),
      'vendor/sanbao-prototype.pin': 'upstream-url: https://github.com/zjgulai/sanbao_ui\n',
      'apps/sage-shell/src/main/index.ts': 'export const SCHEME = "dsh-app"\n',
    })),
  })
  assert.equal(pinBack.passed, false)
  assert.ok(pinBack.violations.some((v) => v.includes('vendor/sanbao-prototype.pin')))

  const tokenBack = checkStitchSurfaceAlignment({
    repoRoot: '/x',
    readFile: fs(good({
      [CONTRACT_REL_PATH]: JSON.stringify(withDecoupling),
      'apps/sage-shell/src/main/index.ts': 'register([dsh, SANBAO_SCHEME_REGISTRATION])\n',
    })),
  })
  assert.equal(tokenBack.passed, false)
  assert.ok(tokenBack.violations.some((v) => v.includes('SANBAO_SCHEME_REGISTRATION')))
})

test('真实仓库上的契约可读且自洽（不断言实现是否已对齐）', () => {
  const root = new URL('../../', import.meta.url).pathname
  const result = checkStitchSurfaceAlignment({ repoRoot: root })
  // 实现可能尚未对齐（这正是本门禁要红的时刻），但契约本身的矛盾不允许存在。
  assert.ok(!result.violations.some((v) => v.includes('契约自相矛盾') || v.includes('契约读不到')), result.violations.join('\n'))
})
