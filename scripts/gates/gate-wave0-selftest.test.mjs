/**
 * 三个 Wave 0 门禁的反向自测（T-W0-04）。
 *
 * 每个判据都要有正例与反例：只测「当前仓库通过」证明不了门禁会红。
 * 空射程必须判红 —— 收集器失效时「零违规」与「全部合规」长得一模一样。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  D04_05_FORBIDDEN_RULES,
  FORBIDDEN_TERMS,
  checkUiTerminology,
  containsTerm,
  extractSkillCopyFragments,
  extractVisibleCopy,
  isDictionaryFile,
} from './gate-ui-terminology.mjs'
import { checkCraft27 } from './gate-craft-27.mjs'
import { checkIpcSecurity, isIpcBoundaryFile } from './gate-ipc-security.mjs'

test('A3 术语：空射程判红', () => {
  const result = checkUiTerminology({ files: [] })
  assert.equal(result.passed, false)
  assert.ok(result.violations.length > 0)
})

test('A3 术语：JSX 文本节点里的禁用词判红', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>添加 MCP 连接器</p>' }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /MCP/)
})

test('A3 术语：可见属性字面量里的禁用词判红', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<button aria-label="添加 MCP">x</button>' }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /jsx-attribute/)
})

test('A3 术语：文案字典里的字面量判红', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts', text: "addButton: '添加 MCP'," }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /dictionary/)
})

test('A3 术语：资产 JSON 的用户可见字段判红', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>正常文案</p>' }],
    assets: [{
      path: 'assets/plugin-market/plugin-market-registry.json',
      field: 'translator.summary',
      text: '随 Harness 批次发布',
    }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /Harness/u)
  assert.match(result.violations[0], /assets\/plugin-market/u)
})

test('A3 术语：资产文件不可读判红，不是空射程', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>正常文案</p>' }],
    assets: [],
    assetIssues: ['assets/experts/expert-registry.json 无法解析'],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /无法解析/u)
})

test('A3 术语：data-reason 属性值豁免', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p data-reason="requestId">加载失败</p>' }],
  })
  assert.equal(result.passed, true)
})

test('A3 术语：折叠诊断区豁免', () => {
  for (const marker of ['data-tech-detail="true"', 'sage-tech-detail-flat']) {
    const result = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: `<div class="${marker}">requestId</div>` }],
    })
    assert.equal(result.passed, true, marker)
  }
})

test('A3 术语：代码标识符与对象属性值不误报', () => {
  const result = checkUiTerminology({
    files: [{
      path: 'apps/sage-shell/src/product/app/desktop/x.tsx',
      text: [
        "import type { requestId } from './x.js'",
        'const connectionId = input.connectionId',
        "const designStatus: 'design_only' = 'design_only'",
        "const channel = 'requestId'",
        '<span>{requestId}</span>',
      ].join('\n'),
    }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('A3 术语：向 SOP 技能展示标题注入禁用词必判红', () => {
  const catalog = [
    'export const SKILL_SOP_BRIEFS_PART_A = {',
    '  "demo-skill": {',
    '    "title": "MCP 连接器配置",',
    '    "summary": "正常简介",',
    '    "sop": "MCP 执行方法不在标题/简介射程",',
    '  },',
    '}',
  ].join('\n')
  const fragments = extractSkillCopyFragments('apps/sage-shell/src/product/experts/skill-sop-catalog-a.ts', catalog)
  // 只抽 title + summary；sop 是执行方法原文，与折叠诊断同性质。
  assert.equal(fragments.length, 2)
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>正常文案</p>' }],
    assets: fragments,
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /MCP/u)
  assert.match(result.violations[0], /demo-skill\.title/u)
})

test('A3 术语：技能展示名称注入禁用词判红，技术键名不误报', () => {
  const fragments = extractSkillCopyFragments(
    'apps/sage-shell/src/product/experts/skill-display-titles.ts',
    '{\n  "apify-mcp": "Apify 数据采集",\n  "clean-skill": "竞品数据采集",\n}',
  )
  assert.equal(fragments.length, 2)
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>正常文案</p>' }],
    assets: fragments,
  })
  assert.equal(result.passed, false)
  assert.equal(result.violations.length, 1)
  assert.match(result.violations[0], /Apify/u)
  assert.match(result.violations[0], /apify-mcp/u)
})

test('A3 术语：JSX 文本中的表达式两侧字面量都扫描', () => {
  const result = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>已保存的 MCP 服务器 · {String(n)} 项</p>' }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /MCP/u)
  assert.match(result.violations[0], /jsx-text/u)
})

test('A3 术语：注释里的禁用词不误报', () => {
  const result = checkUiTerminology({
    files: [{
      path: 'apps/sage-shell/src/product/app/desktop/x.tsx',
      text: '// MCP 连接器\n/* Playbook 与 Provider */\n<p>添加连接</p>',
    }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('A3 术语：IPC 通道名与路径字符串不误报', () => {
  const result = checkUiTerminology({
    files: [{
      path: 'apps/sage-shell/src/product/app/desktop/x.tsx',
      text: "const url = '/.sage/extensions/mcp'\nconst p = 'apps/sage-shell/src/main/security/session-purge.ts'",
    }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('A3 术语：块注释不破坏行号', () => {
  // 块注释占 3 行，第 4 行是文案。
  const fragments = extractVisibleCopy('/* a\nb\nc */\n<p>添加 MCP</p>')
  assert.equal(fragments.length, 1)
  assert.equal(fragments[0].line, 4)
})

test('A3 术语：原 20 个禁用词与 SANBAO-15/35 工程黑话词全部在册', () => {
  for (const term of [
    'MCP', 'BVS', 'design_only', 'Playbook', 'Host', 'DSH', 'Harness', 'Provider', 'generation', 'requestId', 'connectionId', 'data_achieve', 'Apify',
    '经营流', '价值流', 'CVS', 'FLOW-', 'SCN-', '九场景', '业务场景',
    'PID', 'hash', 'root-lock.json', '0600', 'Seatbelt', 'LaunchAgent', 'LaunchAgents', 'PKCE', 'HMAC', 'SKILL.md', 'read_only', 'partial_blocked', 'RFC 8707', 'Cron',
  ]) {
    assert.ok(FORBIDDEN_TERMS.includes(term), term)
  }
  assert.equal(FORBIDDEN_TERMS.length, 20 + 14)
})

test('A3 术语：新增工程黑话按词边界判红，普通词不误报', () => {
  assert.equal(containsTerm('PID 控制器', 'PID'), true)
  assert.equal(containsTerm('PIDGIN 语言', 'PID'), false)
  assert.equal(containsTerm('请检查 root-lock.json', 'root-lock.json'), true)
  assert.equal(containsTerm('文件权限 0600', '0600'), true)
  assert.equal(containsTerm('系统后台唤醒 LaunchAgents', 'LaunchAgents'), true)
  assert.equal(containsTerm('每日 Cron 调度', 'Cron'), true)
  assert.equal(containsTerm('Cronut 甜甜圈', 'Cron'), false)
  assert.equal(containsTerm('hash 校验', 'hash'), true)
  assert.equal(containsTerm('hashtag 话题', 'hash'), false)
})

test('A3 术语：卖家文案中的工程黑话判红，data-tech-detail 折叠区豁免', () => {
  const cases = [
    ['<p>当前 PID 为 1234</p>', false],
    ['<p aria-label="root-lock.json 已损坏">说明</p>', false],
    ['<details data-tech-detail="true"><summary>技术详情</summary><p>PID 1234 · root-lock.json · 0600</p></details>', true],
    ['<p>受 Seatbelt 沙箱保护</p>', false],
    ['<p>请检查 ~/Library/LaunchAgents 权限</p>', false],
  ]
  for (const [text, expectPass] of cases) {
    const res = checkUiTerminology({ files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text }] })
    assert.equal(res.passed, expectPass, text)
  }
})

test('A3 术语：commerce 经营域文案源纳入扫描且纯结构 ID 豁免', () => {
  const leak = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/commerce/overseas-commerce-catalogs.ts', text: "const card = { title: '请到 AGT-006 查看' }" }],
  })
  assert.equal(leak.passed, false, 'AGT-006 inside visible commerce title must be red')
  const structural = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/commerce/overseas-commerce-catalogs.ts', text: "const ownerExpertIds = ['AGT-015', 'AGT-019']" }],
  })
  assert.equal(structural.passed, true, structural.violations.join(' | '))
})

test('A3 术语：WP13.5 场景内部词在 JSX/资产中判红，TS 枚举键不误报', () => {
  for (const term of ['经营流', '价值流', 'CVS', 'FLOW-02', 'SCN-001', '九场景', '业务场景']) {
    const res = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: `<p>标签 ${term}</p>` }],
    })
    assert.equal(res.passed, false, term)
  }
  const tsEnum = checkUiTerminology({
    files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: "const scope = 'business_scenario'\n<span>{scope}</span>" }],
  })
  assert.equal(tsEnum.passed, true, tsEnum.violations.join(' | '))
})

test('A3 术语：大写专名按词边界匹配', () => {
  assert.equal(containsTerm('添加 MCP 连接', 'MCP'), true)
  assert.equal(containsTerm('MCPX 连接', 'MCP'), false)
  assert.equal(containsTerm('Provider 不可用', 'Provider'), true)
  assert.equal(containsTerm('Providers 列表', 'Provider'), false)
})

test('A3 术语：D04-05 全量 24 条脱敏规则精准拦截卖家可见文案与资产，内部代码键不误报', () => {
  assert.equal(D04_05_FORBIDDEN_RULES.length, 24)
  const samples = [
    ['RULE-STORE-ROUTE-CODE', '请前往 ST-03 我的能力页查看状态'],
    ['RULE-DOMAIN-CODE', '隶属产研能力域 D04-05 目录导购'],
    ['RULE-SCENARIO-CODE', '绑定场景 SCN-NEW-02 上架核验'],
    ['RULE-BVS-CODE', '切入主价值流 BVS-02 新品验证'],
    ['RULE-CVS-CODE', '触发支撑价值流 CVS-04 复核'],
    ['RULE-KNOWLEDGE-TIER', '知识切片准入分层 K0-K8 校验通过'],
    ['RULE-WORK-PACKAGE', '首波施工包 WP-D08-10 门禁'],
    ['RULE-OPERATING-SCOPE-IDENT', '请先配置 OperatingScope 六维元组'],
    ['RULE-SPECIALIST-SEAT-ID', '由专家席位 AGT-006 听澜与 specialist-seat-06 承接'],
    ['RULE-MANAGEMENT-SEAT-ID', '上报管理席 MGT-001 汇总审批'],
    ['RULE-DUTY-SLOT-ID', '职责槽 DUTY-AGT-004-01 与 SKILL-AGT-006-02 待补证'],
    ['RULE-PLATFORM-PKG-ID', '依赖平台底座 P-10 数据迁移包'],
    ['RULE-UNIFIED-DECISION-ID', '商业阈值待 UD-29 签署后解封'],
    ['RULE-ARCHITECTURE-GAP-ID', '当前存在架构缺口 GAP-07 未闭合'],
    ['RULE-LEGACY-AGENT-BRAND', '调用旧版 SV-Agent 与 AD-Growth 投放引擎'],
    ['RULE-INTERNAL-SOURCE-REPO', '方法抽取自 paper_to_skills 候选库'],
    ['RULE-CLEANROOM-RED-SOURCE', '引用 SRC-015 与 BOS 众智之门字段'],
    ['RULE-REAL-ASIN-LITERAL', `对标竞品 ${'B0' + 'SYNTH009'} 评论转化表现`],
    ['RULE-OFFICIAL-REVIEW-ID', '官方复盘编号 ORV-20261222-ABC123 待核验'],
    ['RULE-INTERNAL-FLOW-ID', '内部链路 FLOW-ABC123 正在执行'],
    ['RULE-MGT-SKILL-SLOT-ID', '管理席技能槽 SKILL-MGT-001-01 已挂载'],
    ['RULE-SOURCE-CATALOG-ID', '来源目录 SRC-0150 已登记'],
    ['RULE-INTERNAL-COST-MICROS', '底层字段 cost_micros 已上报'],
    ['RULE-INTERNAL-PROTOCOL-JARGON', '协议层 Cordis 已连接'],
  ]
  assert.equal(samples.length, 24)
  for (const [ruleId, sample] of samples) {
    const jsxRes = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: `<p>${sample}</p>` }],
    })
    assert.equal(jsxRes.passed, false, `JSX missing failure for ${ruleId}`)
    assert.ok(jsxRes.violations.some((v) => v.includes(ruleId)), `JSX violation missing ${ruleId}: ${jsxRes.violations.join(' | ')}`)

    const assetRes = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: '<p>正常文案</p>' }],
      assets: [{ path: 'assets/experts/expert-registry.json', field: 'test.title', text: sample }],
    })
    assert.equal(assetRes.passed, false, `Asset missing failure for ${ruleId}`)
    assert.ok(assetRes.violations.some((v) => v.includes(ruleId)), `Asset violation missing ${ruleId}`)
  }

  const cleanResult = checkUiTerminology({
    files: [{
      path: 'apps/sage-shell/src/product/app/desktop/x.tsx',
      text: [
        "const seatId = 'AGT-006'",
        "const asins = ['" + 'B0' + "SYNTH009']",
        '<p data-reason="GAP-07">消费者评论痛点与新品机会诊断（SKU-DEMO-01）</p>',
        '<p>{seatId}</p>',
      ].join('\n'),
    }],
  })
  assert.equal(cleanResult.passed, true, cleanResult.violations.join(' | '))
})

test('A3 术语：字典文件识别', () => {
  assert.equal(isDictionaryFile('apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts'), true)
  assert.equal(isDictionaryFile('apps/sage-shell/src/product/app/desktop/ui/copy-catalog-en.ts'), true)
  assert.equal(isDictionaryFile('apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts'), true)
  assert.equal(isDictionaryFile('apps/sage-shell/src/product/app/desktop/page.tsx'), false)
})

test('Craft v2.7：空射程判红', () => {
  const result = checkCraft27({ files: [] })
  assert.equal(result.passed, false)
})

test('Craft v2.7：禁用态 opacity 数值判红，0.45/0.55 不误报', () => {
  for (const value of ['0.5', '0.4', '0.50', '.5', '40%', '50%']) {
    const result = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: `.a:disabled { opacity: ${value}; }` }] })
    assert.equal(result.passed, false, value)
  }
  for (const value of ['0.45', '0.55', '1', '0', '0.6', '0.3']) {
    const result = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: `.a { opacity: ${value}; }` }] })
    assert.equal(result.passed, true, `${value}: ${result.violations.join(' | ')}`)
  }
})

test('Craft v2.7：opacity-40/50 类名判红', () => {
  for (const className of ['opacity-40', 'opacity-50']) {
    const result = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.tsx', text: `<div className="${className}" />` }] })
    assert.equal(result.passed, false, className)
  }
  assert.equal(checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.tsx', text: '<div className="opacity-45" />' }] }).passed, true)
})

test('Craft v2.7：@layer 判红', () => {
  const result = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: '@layer base { .a { color: red } }' }] })
  assert.equal(result.passed, false)
})

test('Craft v2.7：#c6f432 作文字/细线色判红，作底色不判', () => {
  for (const declaration of ['color: #c6f432', 'border-color: #c6f432', 'outline-color: #c6f432', 'border: 1px solid #c6f432', "color: '#c6f432'"]) {
    const result = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: `.a { ${declaration}; }` }] })
    assert.equal(result.passed, false, declaration)
  }
  const asGround = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: ".a { background: '#c6f432'; }" }] })
  assert.equal(asGround.passed, true, asGround.violations.join(' | '))
  // 同一 TS 对象里的前置 border 属性不得跨行匹配到后面的 accent: '#c6f432'
  const multiEntry = checkCraft27({
    files: [{
      path: 'apps/sage-shell/src/theme-tokens.ts',
      text: "const X = {\n  border: '#d5d1ea',\n  'border-tertiary': '#e7e4f4',\n  accent: '#c6f432',\n}",
    }],
  })
  assert.equal(multiEntry.passed, true, multiEntry.violations.join(' | '))
})

test('Craft v2.7：函数逗号与多行值仍受红线约束，background-color 不误报', () => {
  for (const text of [
    '.a { color: var(--ink, #c6f432); }',
    '.a { color: color-mix(in oklab, white 50%, #c6f432); }',
    '.a { border: 1px\n solid #c6f432; }',
    `const X = { 'border-color': '#c6f432' }`,
  ]) {
    assert.equal(checkCraft27({ files: [{ path: 'sample.ts', text }] }).passed, false, text)
  }
  for (const text of [
    '.a { background-color: #c6f432; }',
    `const X = { border: '#d5d1ea', accent: '#c6f432' }`,
  ]) {
    assert.equal(checkCraft27({ files: [{ path: 'sample.ts', text }] }).passed, true, text)
  }
})

test('Craft v2.7：color-mix(in oklch) 判红，oklab 不判', () => {
  const oklch = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: '.a { color: color-mix(in oklch, #fff 50%, #000); }' }] })
  assert.equal(oklch.passed, false)
  const oklab = checkCraft27({ files: [{ path: 'apps/sage-shell/src/x.ts', text: '.a { color: color-mix(in oklab, #fff 50%, #000); }' }] })
  assert.equal(oklab.passed, true)
})

test('Craft v2.7：注释里的违规不误报', () => {
  const result = checkCraft27({
    files: [{ path: 'apps/sage-shell/src/x.ts', text: '// opacity: 0.5 曾经这样写\n/* @layer 不要用 */\n.a { color: red; }' }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('IPC 安全：空射程判红', () => {
  const result = checkIpcSecurity({ files: [] })
  assert.equal(result.passed, false)
})

test('IPC 安全：写/删未经 assertSafePath 判红', () => {
  const result = checkIpcSecurity({
    files: [{ path: 'apps/sage-shell/src/main/x.ts', text: 'function h(request: ServiceRequest) { rmSync(request.body.path) }' }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /assertSafePath/)
})

test('IPC 安全：写/删经 assertSafePath 放行', () => {
  const result = checkIpcSecurity({
    files: [{
      path: 'apps/sage-shell/src/main/x.ts',
      text: "import { assertSafePath } from './security/path-jail.js'\nfunction h(request: ServiceRequest) { assertSafePath(request.body.path, { allowedRoots: [] }); rmSync('x') }",
    }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('IPC 安全：出站 SSRF 不在本项射程（票据只要求写删守卫与代理两条）', () => {
  const result = checkIpcSecurity({
    files: [{ path: 'apps/sage-shell/src/main/x.ts', text: 'async function h(payload: unknown) { await fetch(String(payload)) }' }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('IPC 安全：未受控代理覆写判红', () => {
  const result = checkIpcSecurity({
    files: [{ path: 'apps/sage-shell/src/main/x.ts', text: 'function h(request: ServiceRequest) { process.env.HTTPS_PROXY = String(request.body.proxy) }' }],
  })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /代理/)
})

test('IPC 安全：经 parseChromiumProxyString 的代理写放行', () => {
  const result = checkIpcSecurity({
    files: [{
      path: 'apps/sage-shell/src/main/x.ts',
      text: 'function h(request: ServiceRequest) { const u = parseChromiumProxyString(String(request.body.pac)); process.env.HTTPS_PROXY = u }',
    }],
  })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('IPC 安全：IPC 边界文件识别', () => {
  assert.equal(isIpcBoundaryFile('apps/sage-shell/src/main/app-service.ts', ''), true)
  assert.equal(isIpcBoundaryFile('apps/sage-shell/src/main/index.ts', ''), true)
  assert.equal(isIpcBoundaryFile('apps/sage-shell/src/main/x.ts', 'function h(request: ServiceRequest) {}'), true)
  assert.equal(isIpcBoundaryFile('apps/sage-shell/src/main/observability/main-logger.ts', 'function write() {}'), false)
})
