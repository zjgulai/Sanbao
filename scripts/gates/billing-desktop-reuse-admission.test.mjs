import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { checkBillingDesktopReuseAdmission, MAP_PATH, ASSETS_PATH } from './billing-desktop-reuse-admission.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')
const readCache = new Map()
const read = (path) => {
  let cached = readCache.get(path)
  if (cached === undefined) {
    cached = readFileSync(join(repoRoot, path), 'utf8')
    readCache.set(path, cached)
  }
  return cached
}
const baseMap = JSON.parse(read(MAP_PATH))
const baseAssets = JSON.parse(read(ASSETS_PATH))
function check(mutate = () => {}, extra = {}) {
  const map = structuredClone(baseMap)
  const assets = structuredClone(baseAssets)
  mutate(map, assets)
  return checkBillingDesktopReuseAdmission({ repoRoot, readFile: (path) => {
    if (path === MAP_PATH) return JSON.stringify(map)
    if (path === ASSETS_PATH) return JSON.stringify(assets)
    return Object.hasOwn(extra, path) ? extra[path] : read(path)
  } })
}

test('冻结基线完整且迁移 pending 时，仅准入台账通过', () => {
  const result = check()
  assert.equal(result.passed, true, result.violations.join('\n'))
  assert.deepEqual(result.counts, { routes: 60, routeFrames: 218, overlayFrames: 11, uniqueFrames: 229, pending: 229, verified: 0 })
  assert.match(result.note, /不证明产品运行/u)
})

const mutations = [
  ['漏 route', (m) => m.routes.pop(), /route/u],
  ['重复 route', (m) => { m.routes[1].route = m.routes[0].route }, /route/u],
  ['漏 frame', (m) => m.routes[0].frames.pop(), /frame/u],
  ['重复 frame', (m) => { m.routes[1].frames[0].id = m.routes[0].frames[0].id }, /frame/u],
  ['同步伪缩分母', (m, a) => { m.routes.pop(); m.denominator.routes--; a.surfaceWitness.routes.pop() }, /见证|分母/u],
  ['未知 ticket', (m) => { m.routes[0].primaryTicket = 'BR-99' }, /ticket/u],
  ['挪到另一已知主责', (m) => { m.routes[0].primaryTicket = 'BR-07' }, /ticket/u],
  ['frame 状态缺失', (m) => { delete m.routes[0].frames[0].migration.verification }, /verification/u],
  ['frame 假 verified', (m) => { m.routes[0].frames[0].migration.verification = 'verified' }, /证据|implementation/u],
  ['deferred 变 ready', (m) => { m.routes[7].plan.exposure = 'product-ready' }, /deferred/u],
  ['design 板开放', (m) => { m.routes[42].plan.exposure = 'product-ready' }, /design-only/u],
  ['暂缓无原因', (m) => { m.routes[7].plan.reason = '' }, /reason/u],
  ['frame 覆盖逃逸暂缓', (m) => { m.routes[7].frames[0].migration.disposition = 'adapt' }, /disposition/u],
  ['demo 放行', (m) => { m.admissionPolicy.demo = 'allowed' }, /demo/u],
  ['资产映射缺失', (m, a) => { delete a.groups[0].files[Object.keys(a.groups[0].files)[0]] }, /资产/u],
  ['资产许可缺失', (m, a) => { delete a.groups[0].license }, /许可/u],
  ['项目权利扩张为公开再授权', (m, a) => { a.rights.scope = '允许任何第三方公开分发与商业再授权' }, /权利范围/u],
  ['页面顶层伪完成', (m) => { m.status = 'product-ready' }, /status/u],
  ['资产顶层伪完成', (m, a) => { a.status = 'migrated-and-verified' }, /status/u],
  ['页面顶层状态缺失', (m) => { delete m.status }, /status/u],
  ['资产顶层状态缺失', (m, a) => { delete a.status }, /status/u],
  ['字体许可缺失', (m, a) => { delete a.fontLicenses[0].evidence }, /OFL/u],
  ['历史头像误准入', (m, a) => { a.exclusions[0].admission = 'admitted' }, /excluded-unselected/u],
  ['来源 ref 改变', (m) => { m.source.ref = '0'.repeat(40) }, /来源/u],
  ['未知帧替换而数量不变', (m) => { m.routes[0].frames[0].id = '999:999' }, /frame/u],
]
for (const [name, mutate, pattern] of mutations) {
  test(name + ' 必须拒绝', () => {
    const result = check(mutate)
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), pattern)
  })
}

for (const [name, readFile] of [
  ['空输入', () => ''],
  ['不可读', () => { throw new Error('unreadable fixture') }],
  ['空对象', () => '{}'],
]) {
  test(name + ' 不得假绿或抛出未处理异常', () => {
    const result = checkBillingDesktopReuseAdmission({ repoRoot, readFile })
    assert.equal(result.passed, false)
    assert.ok(result.violations.length > 0)
  })
}

const hash = (text) => createHash('sha256').update(text).digest('hex')
function completion(mutateProof = () => {}, mutateMigration = () => {}) {
  const sourcePath = 'apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx'
  const proofPath = 'docs/evidence/br01-test-completion.json'
  const proof = { schemaVersion: 1, sourceRef: 'aecc23cbe39d7fb6e8e64454ac7a3592fa9e93f7', frameId: '663:2', ticket: 'BR-06',
    implementationFiles: [{ path: sourcePath, sha256: hash(read(sourcePath)) }],
    verification: { kind: 'runtime', result: 'pass', exitCode: 0, command: 'fixture-only-not-real-product-evidence' } }
  mutateProof(proof)
  const raw = JSON.stringify(proof)
  return check((m) => {
    const state = { implementation: 'implemented', verification: 'verified', exposure: 'product-ready', evidence: { path: proofPath, sha256: hash(raw) } }
    mutateMigration(state)
    m.routes[0].frames[0].migration = state
  }, { [proofPath]: raw })
}

test('未来 implemented/verified 可携同版本仓内证据记录，不永久锁 pending', () => {
  const result = completion()
  assert.equal(result.passed, true, result.violations.join('\n'))
  assert.equal(result.counts.verified, 1)
})

for (const [name, mutate] of [
  ['错 frame', (p) => { p.frameId = 'wrong' }],
  ['错源版本', (p) => { p.sourceRef = '0'.repeat(40) }],
  ['实现已漂移', (p) => { p.implementationFiles[0].sha256 = '0'.repeat(64) }],
  ['实现路径越界', (p) => { p.implementationFiles[0].path = '../outside' }],
  ['只有源码检查', (p) => { p.verification.kind = 'source' }],
]) {
  test(name + ' 的完成证据必须拒绝', () => { assert.equal(completion(mutate).passed, false) })
}
test('完成证据不得依赖 tmp 或仓外路径', () => {
  for (const path of ['tmp/proof.json', '../proof.json', '/proof.json']) {
    assert.equal(completion(() => {}, (m) => { m.evidence.path = path }).passed, false)
  }
})
test('用户归属声明文件不可读必须拒绝', () => {
  const result = check(() => {}, { 'docs/notes/proposed/architecture/2026-11-26-billing-accounts-desktop-reuse.md': '' })
  assert.equal(result.passed, false)
})

const ROOT_TICKETS = 'docs/plans/2026-11-26-sage-root-ownership-tickets.md'
const MAIN_TICKETS = 'docs/plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md'
function replaceTicketText(path, from, to) {
  const baseline = read(path)
  assert.ok(baseline.includes(from), from)
  return { [path]: baseline.replace(from, to) }
}

for (const [name, path, from, to] of [
  ['子票漏号', ROOT_TICKETS, '### BR-54 ·', '### removed-BR-54 ·'],
  ['子票重复编号', ROOT_TICKETS, '### BR-55 ·', '### BR-54 ·'],
  ['子票同数量换号', ROOT_TICKETS, '### BR-54 ·', '### BR-99 ·'],
  ['依赖未知', ROOT_TICKETS, 'Sage；blocked；BR-02；无，S＝O22。', 'Sage；blocked；BR-99；无，S＝O22。'],
  ['依赖环', ROOT_TICKETS, 'Sage；blocked；BR-02；无，S＝O22。', 'Sage；blocked；BR-61；无，S＝O22。'],
  ['子票冒领页面', ROOT_TICKETS, 'Sage；blocked；BR-02；无，S＝O22。', 'Sage；blocked；BR-02；01，S＝O22。'],
  ['未展开却收口BR-03', MAIN_TICKETS, 'Sage；blocked；BR-02、BR-54–78；无', 'Sage；completed；BR-02、BR-54–78；无'],
  ['未展开却解锁BR-03', MAIN_TICKETS, 'Sage；blocked；BR-02、BR-54–78；无', 'Sage；pending；BR-02、BR-54–78；无'],
  ['BR-03漏前置', MAIN_TICKETS, 'BR-02、BR-54–78；无', 'BR-02、BR-54–61；无'],
  ['生命周期合同漏实验', ROOT_TICKETS, 'blocked；BR-54–57、BR-62；无', 'blocked；BR-54–56、BR-62；无'],
  ['维护合同漏存储', ROOT_TICKETS, 'completed；BR-58；无', 'completed；BR-02；无'],
  ['实施展开漏前置', ROOT_TICKETS, 'awaiting-signoff；BR-54–60、BR-62；无', 'awaiting-signoff；BR-54–59、BR-62；无'],
  ['未签认却完成计划', ROOT_TICKETS, 'awaiting-signoff；BR-54–60、BR-62；无', 'completed；BR-54–60、BR-62；无'],
  ['RG漏项', ROOT_TICKETS, '| RG16 |', '| removed-RG16 |'],
  ['RG同数换项', ROOT_TICKETS, '| RG16 |', '| RG99 |'],
  ['RG重复', ROOT_TICKETS, '| RG16 |', '| RG15 |'],
  ['RG未知状态', ROOT_TICKETS, '| BR-67 | mapped |', '| BR-67 | done |'],
  ['研究票冒充已实施', ROOT_TICKETS, '| BR-67 | mapped |', '| BR-54 | verified |'],
  ['缺实施却称mapped', ROOT_TICKETS, '| BR-67 | mapped |', '| 未展开 | mapped |'],
  ['O判据漏项', ROOT_TICKETS, '| O22 |', '| removed-O22 |'],
  ['O关联未知义务', ROOT_TICKETS, '| O01 | RG09、RG16 | BR-03 |', '| O01 | RG99 | BR-03 |'],
]) {
  test(name + ' 必须阻断拆票假绿', () => {
    const result = check(() => {}, replaceTicketText(path, from, to))
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), /ticket|RG|O判据|BR-03/u)
  })
}

test('子票文件缺失或主表缺入口不得漏扫', () => {
  for (const extra of [
    { [ROOT_TICKETS]: '' },
    { [MAIN_TICKETS]: read(MAIN_TICKETS).replaceAll('2026-11-26-sage-root-ownership-tickets.md', 'missing.md') },
  ]) assert.equal(check(() => {}, extra).passed, false)
})

test('可行性与合同完成也不能替代未展开实现', () => {
  const subplan = read(ROOT_TICKETS).replaceAll('；blocked；', '；completed；').replace('completed；BR-54–60、BR-62；无', 'blocked；BR-54–60、BR-62；无')
  assert.equal(check(() => {}, { [ROOT_TICKETS]: subplan }).passed, true)
  const main = read(MAIN_TICKETS).replace('Sage；blocked；BR-02、BR-54–78；无', 'Sage；completed；BR-02、BR-54–78；无')
  assert.equal(check(() => {}, { [ROOT_TICKETS]: subplan, [MAIN_TICKETS]: main }).passed, false)
})

test('设计票自报 implementation 不能使全部根守卫义务假完成', () => {
  const main = read(MAIN_TICKETS)
    .replace('### BR-02 · 数据根归属设计与迁移合同\n', '### BR-02 · 数据根归属设计与迁移合同\n- **类型／规模**：implementation；伪装实施票。\n')
    .replace('Sage；blocked；BR-02、BR-54–78；无', 'Sage；completed；BR-02、BR-54–78；无')
  const subplan = read(ROOT_TICKETS)
    .replaceAll('；blocked；', '；completed；')
    .replace(/\| BR-\d{2}(?:、BR-\d{2})? \| mapped \|/gu, '| BR-02 | verified |')
  const result = check(() => {}, { [MAIN_TICKETS]: main, [ROOT_TICKETS]: subplan })
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /RG.*实施/u)
})

for (const [id, dependencies, primary] of [
  ['BR-06', 'BR-03、BR-05', '01、02。'],
  ['BR-10', 'BR-03、BR-05', '05、10。'],
  ['BR-11', 'BR-03、BR-05', '06、09。'],
  ['BR-21', 'BR-03、BR-20、BR-52', '无，S＝44–48。'],
  ['BR-27', 'BR-03、BR-05', '12、13。'],
  ['BR-31', 'BR-03、BR-05', '24、25。'],
  ['BR-34', 'BR-03、BR-05', '28、30、31、54。'],
  ['BR-44', 'BR-03、BR-06', '55。'],
  ['BR-45', 'BR-03、BR-05', '60。'],
]) {
  test(`${id} 不得删掉 BR-03 依赖`, () => {
    const extra = replaceTicketText(MAIN_TICKETS, `；${dependencies}；${primary}`, `；${dependencies.replace('BR-03、', '')}；${primary}`)
    const result = check(() => {}, extra)
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), new RegExp(`ticket ${id}.*前置`, 'u'))
  })
}

for (const [id, from, to] of [
  ['BR-59', 'blocked；BR-54–57、BR-62；无', 'completed；BR-54–57、BR-62；无'],
]) {
  test(`${id} 不得早于实验依赖完成`, () => {
    const extra = replaceTicketText(ROOT_TICKETS, from, to)
    const result = check(() => {}, extra)
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), new RegExp(`ticket ${id}.*依赖`, 'u'))
  })
}

for (const [name, from, to, pattern] of [
  ['实施票类型伪装planning', 'implementation；executionFit: fits-one-run。provider替换与profile生成为单一结果', 'planning；executionFit: fits-one-run。provider替换与profile生成为单一结果', /ticket BR-63.*前置类型/u],
  ['实施票类型伪装experiment', 'implementation；executionFit: fits-one-run。mcp.ts保存期包装为单一结果', 'experiment；executionFit: fits-one-run。mcp.ts保存期包装为单一结果', /ticket BR-64.*前置类型/u],
  ['实施票漏实验前置', 'blocked；BR-02、BR-55–56；无，S＝O22及O21的进程约束。', 'blocked；BR-02；无，S＝O22及O21的进程约束。', /ticket BR-63.*前置/u],
  ['实施票漏共享载体前置', 'blocked；BR-02、BR-55–56、BR-63；无，S＝O22及受管理执行范围。', 'blocked；BR-02、BR-55–56；无，S＝O22及受管理执行范围。', /ticket BR-64.*前置/u],
  ['实施票早于依赖完成', 'blocked；BR-02、BR-55–56；无，S＝O22及O21的进程约束。', 'completed；BR-02、BR-55–56；无，S＝O22及O21的进程约束。', /ticket BR-63.*依赖/u],
  ['RG映射未登记实施票', '| RG05 | 动态shell、PTY及其派生进程约束 | BR-55 | BR-63 | mapped |', '| RG05 | 动态shell、PTY及其派生进程约束 | BR-55 | BR-99 | mapped |', /RG05.*实施票/u],
  ['RG映射verified但实施票未完成', '| RG06 | MCP SDK spawn与hooks的进程边界（插件直接I/O已按BR-62裁决属宿主信任域、不设进程内边界） | BR-56、BR-62 | BR-63、BR-64 | mapped |', '| RG06 | MCP SDK spawn与hooks的进程边界（插件直接I/O已按BR-62裁决属宿主信任域、不设进程内边界） | BR-56、BR-62 | BR-63、BR-64 | verified |', /RG06.*verified/u],
]) {
  test(name + ' 必须阻断', () => {
    const extra = replaceTicketText(ROOT_TICKETS, from, to)
    const result = check(() => {}, extra)
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), pattern)
  })
}

const scenarioRows = [...read(ROOT_TICKETS).matchAll(/^\| (O\d{2}) \| (RG[^|\n]+) \| BR-03 \|$/gmu)]
assert.equal(scenarioRows.length, 22)
for (const [row, id, mappings] of scenarioRows) {
  test(`${id} 不得缩减合法义务关联`, () => {
    const ids = mappings.split('、')
    const smaller = ids.length > 1 ? ids.slice(0, -1).join('、') : ids[0] === 'RG01' ? 'RG02' : 'RG01'
    const result = check(() => {}, { [ROOT_TICKETS]: read(ROOT_TICKETS).replace(row, `| ${id} | ${smaller} | BR-03 |`) })
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), new RegExp(`O判据 ${id}`, 'u'))
  })
}

for (const [name, from, to] of [
  ['票据正文挪走主责', 'BR-03、BR-05；05、10。', 'BR-03、BR-05；05。'],
  ['票据正文重复主责', 'BR-03、BR-05；05、10。', 'BR-03、BR-05；01、05、10。'],
]) {
  test(name + ' 必须与 map 对账', () => {
    const path = 'docs/plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md'
    const baseline = read(path)
    assert.ok(baseline.includes(from))
    const result = check(() => {}, { [path]: baseline.replace(from, to) })
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), /ticket/u)
  })
}
