#!/usr/bin/env node
// Frozen source witnesses protect the denominator; this gate never reads the sibling repository.
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAP_PATH = 'docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json'
export const ASSETS_PATH = 'docs/specs/2026-11-26-billing-accounts-asset-admission.json'
const TICKETS = 'docs/plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md'
const ROOT_TICKETS = 'docs/plans/2026-11-26-sage-root-ownership-tickets.md'
const NOTE = 'docs/notes/proposed/architecture/2026-11-26-billing-accounts-desktop-reuse.md'
const BASIS = `${NOTE}#素材归属补证2026-11-26`
const RIGHTS_SCOPE = '仅本项目 Sage 产品复用；不推导为通用开源授权、外部权属审计或公开发布批准。'
const SOURCE = {
  repository: 'https://github.com/lillian-maker/Sage-2.0',
  ref: 'aecc23cbe39d7fb6e8e64454ac7a3592fa9e93f7',
  branchLabel: 'feat/billing-accounts',
  routeFile: 'app/src/routes.ts',
  routeBlob: '0c13e3ad7b7e1fd275b70b0e7c1397c6dd9ad1c6',
}
const TREE = '6297d09b453fc4e76bb290de77c40669e386f36c'
// These are acquisition-time witnesses, not hashes of the current product UI or mutable migration state.
const SURFACE_SHA256 = '7c6f1b9fa4d37dd10c88ed9ff9fa7b685ca0640babc080fd0f3a5bb535802356'
const ASSETS_SHA256 = '880e6133fa01781feb06e54259a8fa75cb85a69636eb72555e6ecc1d7b992c04'
const DENOMINATOR = { routes: 60, routeFrames: 218, overlayGroups: 4, overlayFrames: 11, uniqueFrames: 229, adapt: 54, deferred: 5, designOnly: 1 }
const FRAME_KEYS = ['id', 'name', 'state', 'variant', 'width', 'height']
const SHA256 = /^[a-f0-9]{64}$/u
const BLOB = /^[a-f0-9]{40}$/u
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value) => typeof value === 'string' && value.trim().length > 0
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
  return value
}
const digest = (value) => sha256(JSON.stringify(canonical(value)))
const pick = (value, keys) => Object.fromEntries(keys.map((key) => [key, value[key]]))
function safePath(path) {
  return text(path) && !path.includes('\\') && !path.includes(':') && !path.includes('#')
    && !path.split('/').some((part) => !part || part === '.' || part === '..' || part.startsWith('.'))
    && !/^(?:tmp|vendor|archive)\//u.test(path)
}

/** Only checks the in-repository admission contract, not live product readiness. */
export function checkBillingDesktopReuseAdmission({ repoRoot, readFile } = {}) {
  const violations = []
  const require = (ok, message) => { if (!ok) violations.push(message) }
  const read = readFile ?? ((path) => {
    if (!safePath(path)) throw new Error(`非法仓内路径 ${path}`)
    const root = realpathSync(repoRoot)
    const target = realpathSync(join(root, path))
    if (relative(root, target).startsWith('..')) throw new Error(`仓外引用 ${path}`)
    return readFileSync(target, 'utf8')
  })
  const counts = { routes: 0, routeFrames: 0, overlayFrames: 0, uniqueFrames: 0, pending: 0, verified: 0 }
  try {
    const map = JSON.parse(read(MAP_PATH))
    const assets = JSON.parse(read(ASSETS_PATH))
    if (!object(map) || !object(assets) || !Array.isArray(map.routes) || !Array.isArray(map.overlays)
      || !object(assets.surfaceWitness) || !Array.isArray(assets.groups) || !Array.isArray(assets.fontLicenses)) {
      throw new Error('准入输入形状不完整')
    }
    require(map.schemaVersion === 1 && assets.schemaVersion === 1, 'schemaVersion 必须为 1')
    require(map.status === 'source-baseline-not-implementation-evidence', 'surface-map status 不得声明产品完成')
    require(assets.status === 'offline-source-and-rights-ledger-not-product-acceptance', 'asset-admission status 不得声明迁入或验收完成')
    for (const [key, value] of Object.entries(SOURCE)) {
      require(map.source?.[key] === value && assets.source?.[key] === value, `来源 ${key} 与冻结源不符`)
    }
    require(assets.source?.tree === TREE, '来源 tree 与冻结源不符')
    require(digest(map.denominator) === digest(DENOMINATOR), '分母必须保持 60 / 218+11 / 229 / 54+5+1')
    require(digest(assets.surfaceWitness) === SURFACE_SHA256, '独立来源见证变更或分母伪缩')
    require(map.admissionPolicy?.scope === 'offline-ledger-only', '准入不得提升为产品验收')
    require(map.admissionPolicy?.demo === 'forbidden', 'demo 默认禁止')
    require(map.tickets === TICKETS, 'ticket 权威路径不符')
    require(safePath(map.spec) && text(read(map.spec)), '规格引用不可达')
    const mainTicketsText = read(TICKETS)
    const rootTicketsText = read(ROOT_TICKETS)
    require(mainTicketsText.includes(`(${ROOT_TICKETS.split('/').at(-1)})`), 'ticket 总表缺根归属子票入口')
    const ticketsText = `${mainTicketsText}\n${rootTicketsText}`
    const blocks = [...ticketsText.matchAll(/^### (BR-\d{2}) ·[^\n]*\n([\s\S]*?)(?=^### |$(?![\s\S]))/gmu)]
    const ticketIds = blocks.map((m) => m[1])
    const sequence = (prefix, start, end) => Array.from({ length: end - start + 1 }, (_, i) => `${prefix}${String(start + i).padStart(2, '0')}`)
    require(JSON.stringify(ticketIds) === JSON.stringify(sequence('BR-', 1, 78)), 'ticket 清单必须保持 BR-01–78 连续唯一')
    for (const [body, start, end] of [[mainTicketsText, 1, 53], [rootTicketsText, 54, 78]]) {
      require(JSON.stringify([...body.matchAll(/^### (BR-\d{2}) ·/gmu)].map((m) => m[1])) === JSON.stringify(sequence('BR-', start, end)), 'ticket 必须在唯一所属文件登记')
    }
    const expandDependencies = (raw, label) => {
      if (raw === '无') return []
      const ids = []
      for (const part of raw.split('、')) {
        const match = part.match(/^BR-(\d{2})(?:[–—-](?:BR-)?(\d{2}))?$/u)
        if (!match) { require(false, `ticket ${label} 依赖形状无效`); continue }
        const end = Number(match[2] ?? match[1])
        require(end >= Number(match[1]), `ticket ${label} 依赖范围倒置`)
        ids.push(...sequence('BR-', Number(match[1]), end))
      }
      require(new Set(ids).size === ids.length, `ticket ${label} 重复依赖`)
      return ids
    }
    const tickets = new Map()
    for (const [_, id, body] of blocks) {
      const header = body.match(/^- \*\*仓／状态／依赖／P\*\*：[^；\n]+；([^；\n]+)；([^；\n]+)；([^。\n]+)/mu)
      if (!header) { require(false, `ticket ${id} 缺完整合同`); continue }
      const primary = header[3].split(/，S＝/u)[0]
      const type = body.match(/^- \*\*类型／规模\*\*：([a-z-]+)；/mu)?.[1]
      require(['pending', 'blocked', 'decision-blocked', 'awaiting-signoff', 'completed'].includes(header[1]), `ticket ${id} 状态无效`)
      require(['允许／复用', '任务', 'Red → Green', '停止／回退'].every((field) => body.includes(`**${field}**`)), `ticket ${id} 合同字段缺失`)
      tickets.set(id, { status: header[1], dependencies: expandDependencies(header[2], id), primary, type })
      if (Number(id.slice(3)) >= 54) {
        require(primary === '无', `ticket ${id} 不得新增页面 P 主责`)
        const expectedType = Number(id.slice(3)) <= 58 || id === 'BR-62' ? 'experiment' : Number(id.slice(3)) <= 60 ? 'contract' : id === 'BR-61' ? 'planning' : 'implementation'
        require(type === expectedType, `ticket ${id} 前置类型不得冒充实施`)
      }
    }
    const visited = new Set()
    const active = new Set()
    function visit(id) {
      if (active.has(id)) { require(false, `ticket 依赖环 ${id}`); return }
      if (visited.has(id)) return
      active.add(id)
      for (const dependency of tickets.get(id)?.dependencies ?? []) {
        require(tickets.has(dependency), `ticket ${id} 未知依赖 ${dependency}`)
        if (tickets.has(dependency)) visit(dependency)
      }
      active.delete(id); visited.add(id)
    }
    for (const id of tickets.keys()) visit(id)
    const requiredDependencies = new Map([
      ...sequence('BR-', 54, 58).map((id) => [id, id === 'BR-56' ? ['BR-02', 'BR-55'] : ['BR-02']]),
      ['BR-59', [...sequence('BR-', 54, 57), 'BR-62']], ['BR-60', ['BR-58']], ['BR-61', [...sequence('BR-', 54, 60), 'BR-62']], ['BR-62', ['BR-02']],
      ['BR-63', ['BR-02', 'BR-55', 'BR-56']], ['BR-64', ['BR-02', 'BR-55', 'BR-56', 'BR-63']], ['BR-65', ['BR-02', 'BR-57']], ['BR-66', ['BR-02', 'BR-54']],
      ['BR-67', ['BR-02', 'BR-54']],
      ['BR-68', ['BR-02', 'BR-54']],
      ['BR-69', ['BR-02', 'BR-59']],
      ['BR-70', ['BR-02', 'BR-58']],
      ['BR-71', ['BR-02', 'BR-59']],
      ['BR-72', ['BR-02', 'BR-59']],
      ['BR-73', ['BR-02', 'BR-59']],
      ['BR-74', ['BR-02', 'BR-59']],
      ['BR-75', ['BR-02', 'BR-59']],
      ['BR-76', ['BR-02', 'BR-60']],
      ['BR-77', ['BR-02', 'BR-60']],
      ['BR-78', ['BR-02', 'BR-60']],
      ...['BR-06', 'BR-10', 'BR-11', 'BR-21', 'BR-27', 'BR-31', 'BR-34', 'BR-44', 'BR-45'].map((id) => [id, ['BR-03']]),
    ])
    for (const [id, required] of requiredDependencies) {
      require(required.every((dependency) => tickets.get(id)?.dependencies.includes(dependency)), `ticket ${id} 缺必需前置`)
    }
    for (const [id, ticket] of tickets) {
      if (ticket.status === 'completed') require(ticket.dependencies.every((dependency) => tickets.get(dependency)?.status === 'completed'), `ticket ${id} 不能早于依赖完成`)
    }
    const summary = tickets.get('BR-03')
    require(summary?.type === 'summary', 'BR-03 必须是汇总验收票')
    require(['BR-02', ...sequence('BR-', 54, 78)].every((id) => summary?.dependencies.includes(id)), 'BR-03 缺必需前置依赖')
    const obligations = [...rootTicketsText.matchAll(/^\| (RG\d{2}) \| ([^|\n]+) \| ([^|\n]+) \| ([^|\n]+) \| ([^|\n]+) \|$/gmu)]
    require(JSON.stringify(obligations.map((row) => row[1])) === JSON.stringify(sequence('RG', 1, 16)), 'RG 必须保持 16 项连续唯一义务')
    // Implementation IDs are admitted with their actual tickets, never by a document's self-declared type.
    const rootImplementationTickets = new Set(sequence('BR-', 63, 78))
    let allVerified = obligations.length === 16
    for (const [_, id, title, owners, mapped, state] of obligations) {
      require(text(title), `RG ${id} 缺义务`)
      const expanders = expandDependencies(owners, id)
      require(expanders.length > 0 && expanders.every((owner) => tickets.has(owner)), `RG ${id} 展开责任无效`)
      require(['unexpanded', 'mapped', 'verified'].includes(state), `RG ${id} 状态无效`)
      if (state !== 'verified') allVerified = false
      if (state === 'unexpanded') require(mapped === '未展开', `RG ${id} 未展开状态不应带实施票`)
      else {
        const implementations = expandDependencies(mapped, id)
        require(implementations.length > 0, `RG ${id} 缺具名实施票`)
        for (const implementation of implementations) {
          const ticket = tickets.get(implementation)
          require(rootImplementationTickets.has(implementation) && ticket?.type === 'implementation', `RG ${id} 缺独立登记的根守卫实施票，不得由正文自报类型放行`)
          require(summary?.dependencies.includes(implementation), `BR-03 未直接依赖 RG ${id} 实施票`)
          if (state === 'verified') require(ticket?.status === 'completed', `RG ${id} verified 缺已完成实施票`)
        }
      }
    }
    const scenarioMinimum = {
      O01: ['RG09', 'RG16'], O02: ['RG07', 'RG08', 'RG16'],
      O03: ['RG07', 'RG08'], O04: ['RG07', 'RG08'], O05: ['RG08', 'RG09', 'RG16'],
      O06: ['RG08', 'RG10'], O07: ['RG08', 'RG14', 'RG16'], O08: ['RG14'],
      O09: ['RG08', 'RG16'], O10: ['RG09', 'RG11', 'RG12', 'RG16'],
      O11: ['RG10', 'RG11', 'RG12', 'RG13'], O12: ['RG10', 'RG13'],
      O13: ['RG11', 'RG12', 'RG13'], O14: ['RG08', 'RG10', 'RG13'], O15: ['RG08'],
      O16: ['RG08', 'RG10', 'RG14'], O17: ['RG14'], O18: ['RG15'],
      O19: ['RG09', 'RG16'], O20: ['RG10', 'RG16'], O21: ['RG07', 'RG11', 'RG12', 'RG13'],
      O22: ['RG01', 'RG02', 'RG03', 'RG04', 'RG05', 'RG06'],
    }
    const scenarios = [...rootTicketsText.matchAll(/^\| (O\d{2}) \| ([^|\n]+) \| ([^|\n]+) \|$/gmu)]
    require(JSON.stringify(scenarios.map((row) => row[1])) === JSON.stringify(sequence('O', 1, 22)), 'O判据 必须保持 22 项连续唯一')
    for (const [_, id, mapped, owner] of scenarios) {
      const ids = mapped.split('、')
      require(ids.every((item) => obligations.some((row) => row[1] === item)) && owner === 'BR-03', `O判据 ${id} 义务/验收归属无效`)
      require(scenarioMinimum[id]?.every((item) => ids.includes(item)), `O判据 ${id} 缺最低必需义务关联`)
    }
    if (obligations.some((row) => row[5] === 'unexpanded')) require(tickets.get('BR-61')?.status === 'blocked', 'ticket BR-61 必需义务未展开前必须保持 blocked')
    if (!allVerified) require(summary?.status === 'blocked', 'BR-03 必需实施未 verified 前必须保持 blocked')
    const primaryOwners = new Map()
    for (const match of blocks) {
      const primary = /\*\*仓／状态／依赖／P\*\*：[^；\n]*；[^；\n]*；[^；\n]*；([^。\n]+)/u.exec(match[2])?.[1].split(/，S＝/u)[0]
      if (primary === '无') continue
      if (!text(primary)) { require(false, `ticket ${match[1]} 缺 P 声明`); continue }
      for (const part of primary.split('、')) {
        const range = /^(\d{2})(?:[–—-](\d{2}))?$/u.exec(part)
        if (!range) { require(false, `ticket ${match[1]} P 形状无效`); continue }
        const end = Number(range[2] ?? range[1])
        require(Number(range[1]) >= 1 && end <= 60 && end >= Number(range[1]), `ticket ${match[1]} P 范围无效`)
        for (let index = Number(range[1]); index <= Math.min(end, 60); index++) {
          const id = String(index).padStart(2, '0')
          require(!primaryOwners.has(id), `ticket ${id} 重复主责`)
          primaryOwners.set(id, match[1])
        }
      }
    }
    require(primaryOwners.size === 60, 'ticket P 主责分母必须为 60')
    const note = read(NOTE)
    require(note.includes('## 素材归属补证（2026-11-26）') && note.includes('全部自有原创'), '素材归属声明不可达')
    require(assets.rights?.id === 'first-party-project-reuse' && assets.rights?.basis === BASIS, '素材权利依据缺失')
    require(assets.rights?.scope === RIGHTS_SCOPE, '素材权利范围必须保持已确认的项目复用边界')

    const frames = new Set()
    const routes = new Set()
    const auditIds = new Set()
    const overlays = new Set()
    const dispositions = { adapt: 0, deferred: 0, 'design-only': 0 }
    function evidenceFor(frame, migration) {
      const evidence = migration.evidence
      if (!object(evidence) || !safePath(evidence.path) || !evidence.path.startsWith('docs/') || !SHA256.test(evidence.sha256)) {
        require(false, `frame ${frame.id} 缺仓内同版本证据引用`)
        return
      }
      try {
        const raw = read(evidence.path)
        require(sha256(raw) === evidence.sha256, `frame ${frame.id} 证据摘要不符`)
        const proof = JSON.parse(raw)
        require(proof.schemaVersion === 1 && proof.sourceRef === SOURCE.ref && proof.frameId === frame.id
          && proof.ticket === migration.ticket, `frame ${frame.id} 证据绑定不符`)
        require(Array.isArray(proof.implementationFiles) && proof.implementationFiles.length > 0, `frame ${frame.id} 缺实现版本证据`)
        for (const file of proof.implementationFiles ?? []) {
          require(safePath(file.path) && file.path.startsWith('apps/sage-shell/src/') && SHA256.test(file.sha256), `frame ${frame.id} 非法实现证据路径`)
          if (safePath(file.path)) require(sha256(read(file.path)) === file.sha256, `frame ${frame.id} 实现版本已变化`)
        }
        if (migration.verification === 'verified') {
          require(proof.verification?.kind === 'runtime' && proof.verification?.result === 'pass'
            && proof.verification?.exitCode === 0 && text(proof.verification?.command), `frame ${frame.id} 缺运行验收证据记录`)
        }
      } catch (error) { require(false, `frame ${frame.id} 证据不可读：${error.message}`) }
    }
    for (const kind of ['routes', 'overlays']) {
      const expected = assets.surfaceWitness[kind]
      if (!Array.isArray(expected)) throw new Error(`${kind} 见证缺失`)
      require(map[kind].length === (kind === 'routes' ? 60 : 4), `${kind} 数量不符`)
      for (const row of map[kind]) {
        if (!object(row) || !Array.isArray(row.frames)) throw new Error(`${kind} / frame 形状无效`)
        const key = kind === 'routes' ? row.auditId : row.name
        const witness = expected.find((item) => (kind === 'routes' ? item.auditId : item.name) === key)
        if (!witness) { require(false, `${kind} ${key} 没有来源见证`); continue }
        for (const [field, value] of Object.entries(witness)) {
          if (['frameIds', 'framesSha256'].includes(field)) continue
          require(row[field] === value, `${kind} ${key} ${field === 'primaryTicket' ? 'ticket' : field} 与冻结见证不符`)
        }
        require(ticketIds.includes(row.primaryTicket), `${kind} ${key} 未知 ticket`)
        const disposition = kind === 'routes' ? row.disposition : 'adapt'
        if (kind === 'routes') {
          counts.routes++
          require(primaryOwners.get(row.auditId) === row.primaryTicket, `route ${key} ticket 与票据 P 主责不一致`)
          require(!routes.has(row.route) && !auditIds.has(row.auditId), `重复 route / auditId ${key}`)
          routes.add(row.route); auditIds.add(row.auditId)
          dispositions[disposition] = (dispositions[disposition] ?? 0) + 1
        } else {
          require(!overlays.has(row.name), `重复 overlay ${row.name}`)
          overlays.add(row.name)
        }
        require(digest(row.frames.map((frame) => frame.id).sort()) === digest([...witness.frameIds].sort()), `${kind} ${key} frame 集合缺失、重复或漂移`)
        require(digest(row.frames.map((frame) => pick(frame, FRAME_KEYS))) === witness.framesSha256, `${kind} ${key} frame 来源摘要不符`)
        const plan = row.plan
        if (!object(plan)) throw new Error(`${kind} ${key} 缺 frame 继承计划`)
        require(plan.disposition === disposition && plan.ticket === row.primaryTicket, `${kind} ${key} disposition / ticket 继承不一致`)
        require(text(plan.reason), `${kind} ${key} 缺 reason`)
        require(plan.demo === 'forbidden', `${kind} ${key} demo 禁止放行`)
        require(['blocked', 'product-ready'].includes(plan.exposure), `${kind} ${key} exposure 非法`)
        if (disposition !== 'adapt') require(plan.exposure === 'blocked', `${disposition} ${key} 不得开放产品入口`)
        for (const frame of row.frames) {
          require(!frames.has(frame.id), `重复 frame ${frame.id}`)
          frames.add(frame.id)
          counts[kind === 'routes' ? 'routeFrames' : 'overlayFrames']++
          if (!object(frame.migration)) { require(false, `frame ${frame.id} 缺 implementation / verification`); continue }
          const migration = { ...plan, ...frame.migration }
          require(migration.disposition === disposition, `frame ${frame.id} disposition 不得逃逸所属页面`)
          require(migration.ticket === row.primaryTicket && ticketIds.includes(migration.ticket), `frame ${frame.id} ticket 责任不符`)
          require(text(migration.reason), `frame ${frame.id} 缺 reason`)
          require(migration.demo === 'forbidden', `frame ${frame.id} demo 禁止放行`)
          require(['pending', 'blocked', 'implemented'].includes(frame.migration.implementation), `frame ${frame.id} implementation 无效`)
          require(['pending', 'blocked', 'verified'].includes(frame.migration.verification), `frame ${frame.id} verification 无效`)
          require(['blocked', 'product-ready'].includes(migration.exposure), `frame ${frame.id} exposure 非法`)
          if (migration.implementation === 'pending') counts.pending++
          if (migration.verification === 'verified') {
            counts.verified++
            require(migration.implementation === 'implemented', `frame ${frame.id} verified 缺 implemented implementation`)
          }
          if (disposition !== 'adapt') require(migration.exposure === 'blocked' && migration.implementation !== 'implemented'
            && migration.verification !== 'verified', `${disposition} frame ${frame.id} 不得提升为已实现 / 已验收 / ready`)
          if (migration.exposure === 'product-ready' || plan.exposure === 'product-ready') {
            require(disposition === 'adapt' && migration.implementation === 'implemented' && migration.verification === 'verified', `frame ${frame.id} product-ready 缺实现与验收`)
          }
          if (migration.implementation === 'implemented' || migration.verification === 'verified') evidenceFor(frame, migration)
          else require(frame.migration.evidence === undefined, `frame ${frame.id} pending 不得携完成证据`)
        }
      }
    }
    counts.uniqueFrames = frames.size
    require(counts.routeFrames === 218 && counts.overlayFrames === 11 && counts.uniqueFrames === 229, 'frame 分母不守恒')
    require(dispositions.adapt === 54 && dispositions.deferred === 5 && dispositions['design-only'] === 1, 'route disposition 分母不守恒')

    const assetPaths = new Set()
    const families = new Map(assets.fontLicenses.map((license) => [license.id, license]))
    require(assets.fontLicenses.length === 6 && families.size === 6, '六族 OFL 许可记录不完整')
    for (const license of assets.fontLicenses) {
      const evidence = license.evidence
      require(license.license === 'OFL-1.1' && object(evidence) && safePath(evidence.path)
        && evidence.path === `app/src/assets/fonts/${license.id}/OFL.txt` && BLOB.test(evidence.blob)
        && SHA256.test(evidence.sha256) && evidence.title === 'SIL OPEN FONT LICENSE Version 1.1'
        && text(evidence.copyright) && license.conditions?.length === 4, `OFL ${license.id} 来源/许可证据缺失`)
    }
    for (const group of assets.groups) {
      if (!object(group.files)) throw new Error(`资产 ${group.id} 路径映射缺失`)
      require(safePath(group.prefix?.slice(0, -1)) && group.prefix.endsWith('/'), `资产 ${group.id} 非法来源路径`)
      require(group.count > 0 && Object.keys(group.files).length === group.count, `资产 ${group.id} 文件分母不符`)
      require(group.admission === 'eligible-not-migrated', `资产 ${group.id} 准入不等于迁入`)
      require(['first-party-project-reuse', 'OFL-1.1'].includes(group.license), `资产 ${group.id} 许可缺失`)
      if (group.license === 'first-party-project-reuse') require(group.basis === BASIS, `资产 ${group.id} 用户权利依据不可达`)
      else require(group.basis === `fontLicenses/${group.id.slice(5)}` && families.has(group.id.slice(5)), `资产 ${group.id} OFL 记录不可达`)
      for (const [name, blob] of Object.entries(group.files)) {
        const path = group.prefix + name
        require(safePath(path) && BLOB.test(blob) && !assetPaths.has(path), `资产 ${path} 路径/blob 无效或重复`)
        require(!path.startsWith('digital-employees/'), `资产 ${path} 属 excluded-unselected`)
        assetPaths.add(path)
      }
    }
    require(assetPaths.size === 935, '资产准入文件分母须为 935（含产品标识组件）')
    require(assetPaths.has('app/src/assets/icons/grid--639-238.svg'), '资产原 manifest 漏项未补登记')
    require(assets.exclusions?.length === 1 && assets.exclusions[0].admission === 'excluded-unselected'
      && assets.exclusions[0].derivedFiles === 1632 && text(assets.exclusions[0].reason), '历史 digital-employees 必须 excluded-unselected，不能冒充逐项准入')
    require(digest(pick(assets, ['sourceManifest', 'manifestOmissions', 'fontLicenses', 'groups', 'exclusions'])) === ASSETS_SHA256,
      '资产来源/映射/许可冻结见证不符')
  } catch (error) {
    violations.push(`准入输入不可读或形状无效：${error.message}`)
  }
  return { passed: violations.length === 0, violations, counts,
    note: `离线准入台账：${counts.routes} routes / ${counts.uniqueFrames} frames；pending=${counts.pending} verified=${counts.verified}；不证明产品运行、外部权属审计或发布批准` }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkBillingDesktopReuseAdmission({ repoRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../..') })
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  process.exitCode = result.passed ? 0 : 1
}
