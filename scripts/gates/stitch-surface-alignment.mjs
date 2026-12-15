/**
 * 「桌面壳层 × Stitch SageOS 2.7」对齐门禁。
 *
 * ## 为什么需要它
 *
 * 2026-11-09 复核：ADR-0438 D3/D4 于 2026-11-06 批准移除侧栏 mode-tabs 与「运行模式」入口，
 * 三轮 MECE 收敛（ADR-0442 B1–B4）之后，`desktop-sidebar-shell.tsx:291-309` 仍在渲染它们；
 * 「工作区待接入 / 运行模式未知 / 模型凭据未配置」三枚 chip 同样原样在屏。
 *
 * 它们活下来不是因为没人知道，而是因为：
 *
 * 1. 唯一的全页面仪器 `all-pages-sweep` 的页面清单**从当前实现抄**，只能证明「能渲染」，
 *    不能证明「应该有」（P-02 仪器假绿的一种：仪器与被测对象同源）。
 * 2. `desktop-page.spec.tsx` 把这些文字写成**正向断言**，删了就门禁红，于是缺陷获得回归保护。
 * 3. 全仓 `scripts/` 对设计稿 0 命中——没有任何机制拿设计稿当期望值。
 *
 * 本项把期望值的家搬到 `docs/specs/2026-12-12-stitch-27-surface-contract.json`：
 * 该文件由 Stitch SageOS 2.7 本地原型证据手写；门禁**不**从实现生成任何期望。
 *
 * 2026-12-12（ADR-0653）：期望值真源由 Figma `Sage App 设计` 转移为本地 Stitch 原型
 * `sage_evo_v5/stitch_sageos/`，本门禁随之更名并改读新契约。判据机制不变。
 *
 * 2026-12-16：视觉真源由本地原型转移为线上 Stitch SageOS 项目（见
 * `docs/notes/implemented/surface/2026-12-16-stitch-online-visual-authority.md`）。
 * 本门禁只读契约里的 sidebar/forbidden/sweepPages，**不读** sourceRoot，故判据机制不变。
 *
 * ## 判据
 *
 * 1. **侧栏集合与定序**（required）：`desktop-sidebar-shell.tsx` 的 `navigation` 常量按顺序
 *    等于契约 `sidebar.navigation`；`brandRow` 与 `belowDivider` 的每个标签都在侧栏源码里出现。
 * 2. **禁止词**（forbidden）：`kind: 'shell'` 的 token 不得出现在 `shellFiles` 的**非注释**源码里。
 *    注释先剥掉——注释解释为什么删，允许提到旧名字。`kind: 'page-union'` 的 token 不扫源码，
 *    它只进判据三。
 * 3. **Page 联合**：`pageUnionFile` 里 `type Page = ...` 的值集合不得含 `kind: 'page-union'`
 *    的禁止值。
 * 4. **首页必备词**（required）：`requiredHomeTokens` 必须出现在 `desktop-home-content.tsx` 非注释源码里。
 * 5. **契约自洽**：`kind: 'shell'` 的 forbidden 其 `stitchHits` 必须为 0；required 的 `stitchHits`
 *    必须 > 0。`kind: 'page-union'` 的 `stitchHits` 记录该词在原型业务文案里的合法出现数，
 *    **不参与本判据**——它衡量的是业务文案，与 Page 联合成员是否复辟是两个不同的事实。
 * 6. **空射程判红**：契约读不到、shellFiles 一个都读不到、`navigation` 常量找不到，一律判红。
 *
 * ## 本项**不**检查什么
 *
 * 1. 渲染结果。本项读源码文本；真浏览器里的 a11y 树由 all-pages-sweep 与 agent-desktop 取证管。
 * 2. 壳层以外的页面文字（专家 / 知识中心 / 扩展…）。那是第 4 批逐页矩阵的射程。
 * 3. 设置 pane 内部对「运行模式」一词的使用（`settings-view.tsx`）——不在 shellFiles 内。
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const CONTRACT_REL_PATH = 'docs/specs/2026-12-12-stitch-27-surface-contract.json'

export const SIDEBAR_GROUP_LABEL_BY_ID = Object.freeze({
  work: '工作',
  resources: '资源',
})

/** 剥掉 `//` 行注释与 `/* *\/` 块注释（含 JSX 的 `{/* *\/}`），保留换行以便行号对得上源文件。 */
export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
}

/** 读契约；形状不对直接抛，由调用方转成判红。 */
export function loadContract(repoRoot) {
  const text = readFileSync(join(repoRoot, ...CONTRACT_REL_PATH.split('/')), 'utf8')
  const contract = JSON.parse(text)
  for (const key of ['sidebar', 'forbidden', 'requiredHomeTokens', 'shellFiles', 'pageUnionFile', 'sweepPages']) {
    if (contract[key] === undefined) throw new Error(`契约缺字段 ${key}`)
  }
  for (const key of ['brandRow', 'navigation', 'belowDivider']) {
    if (!Array.isArray(contract.sidebar[key]) || contract.sidebar[key].length === 0) {
      throw new Error(`契约 sidebar.${key} 必须是非空数组`)
    }
  }
  if (contract.sidebar.groups !== undefined) {
    if (!Array.isArray(contract.sidebar.groups) || contract.sidebar.groups.length === 0) {
      throw new Error('契约 sidebar.groups 必须是非空数组')
    }
    for (const group of contract.sidebar.groups) {
      if (typeof group?.label !== 'string' || !Array.isArray(group?.items) || group.items.length === 0) {
        throw new Error('契约 sidebar.groups 每项必须包含 label 与非空 items')
      }
    }
  }
  return contract
}

/** 从侧栏源码抽 `const navigation = [ { label: '…' }, … ]` 的标签顺序。 */
export function extractNavigationLabels(sidebarSource) {
  const block = /const navigation\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(sidebarSource)?.[1]
  if (block === undefined) return undefined
  return [...block.matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1])
}

/** 从侧栏源码抽 `{ label, group }` 归属条目，用于校验两分类分组映射。 */
export function extractNavigationEntries(sidebarSource) {
  const block = /const navigation\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(sidebarSource)?.[1]
  if (block === undefined) return undefined
  return [...block.matchAll(/\{([^{}]*)\}/g)]
    .map((m) => {
      const body = m[1]
      const label = /label:\s*'([^']+)'/.exec(body)?.[1]
      if (label === undefined) return undefined
      const groupMatch = /group:\s*(null|'([^']+)')/.exec(body)
      const group = groupMatch === null ? undefined : groupMatch[1] === 'null' ? null : groupMatch[2]
      return { label, group }
    })
    .filter((entry) => entry !== undefined)
}

/** 从 Page 联合源码抽值集合。 */
export function extractPageUnion(source) {
  const block = /export type Page\s*=([\s\S]*?)(?:\n\s*\n|\nexport |\nfunction |\nconst )/.exec(source)?.[1]
  if (block === undefined) return undefined
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1])
}

/**
 * 校验项实现。
 * @param {{repoRoot: string, readFile?: (rel: string) => string | undefined}} options
 * @returns {{passed: boolean, violations: string[], note?: string}}
 */
export function checkStitchSurfaceAlignment({ repoRoot, readFile }) {
  const read = readFile ?? ((rel) => {
    try {
      return readFileSync(join(repoRoot, ...rel.split('/')), 'utf8')
    } catch {
      return undefined
    }
  })
  const violations = []

  let contract
  try {
    const text = read(CONTRACT_REL_PATH)
    if (text === undefined) throw new Error('文件不存在')
    contract = JSON.parse(text)
    for (const key of ['sidebar', 'forbidden', 'requiredHomeTokens', 'shellFiles', 'pageUnionFile']) {
      if (contract[key] === undefined) throw new Error(`缺字段 ${key}`)
    }
  } catch (error) {
    return {
      passed: false,
      violations: [`契约读不到或形状不对：${CONTRACT_REL_PATH}（${error.message}）——期望值的家没了，本项此时没有在保护任何东西`],
    }
  }

  // 判据五：契约自洽（按 kind 适用）。
  for (const item of contract.forbidden) {
    if (item.kind === 'page-union') continue // 只禁 Page 联合成员，命中数衡量业务文案
    if (item.stitchHits !== 0) {
      violations.push(`契约自相矛盾：shell 禁止词「${item.token}」的 stitchHits=${String(item.stitchHits)}，只有 0 命中的词才能进禁止表`)
    }
  }
  for (const item of contract.requiredHomeTokens) {
    if (!(item.stitchHits > 0)) {
      violations.push(`契约自相矛盾：required「${item.token}」的 stitchHits=${String(item.stitchHits)}，没有设计稿命中的词不能当必备词`)
    }
  }

  // 读壳层源码。
  const sources = new Map()
  for (const rel of contract.shellFiles) {
    const text = read(rel)
    if (text === undefined) {
      violations.push(`壳层文件读不到：${rel}——射程缩了，判红`)
      continue
    }
    sources.set(rel, stripComments(text))
  }
  if (sources.size === 0) {
    return { passed: false, violations: [...violations, '壳层文件一个都读不到，射程为空'] }
  }

  // 判据一：侧栏集合、定序与两分类归属。
  const sidebarRel = contract.shellFiles.find((rel) => rel.endsWith('desktop-sidebar-shell.tsx'))
  const sidebar = sidebarRel === undefined ? undefined : sources.get(sidebarRel)
  if (sidebar === undefined) {
    violations.push('契约 shellFiles 里没有 desktop-sidebar-shell.tsx，侧栏定序无从核对')
  } else {
    const labels = extractNavigationLabels(sidebar)
    if (labels === undefined) {
      violations.push('侧栏源码里找不到 `const navigation = [...] as const`——定序判据失去射程')
    } else if (labels.join('|') !== contract.sidebar.navigation.join('|')) {
      violations.push(
        `侧栏导航定序与契约不一致：实现=[${labels.join(' / ')}]，契约=[${contract.sidebar.navigation.join(' / ')}]`
        + '（ADR-0589 D1 / SUI-05：两分类导航「工作 / 资源」，搜索置顶）',
      )
    }
    if (Array.isArray(contract.sidebar.groups)) {
      const belowOverlap = contract.sidebar.belowDivider.filter((label) => contract.sidebar.navigation.includes(label))
      if (belowOverlap.length > 0) {
        violations.push(`契约自相矛盾：belowDivider 与 navigation 存在重复入口「${belowOverlap.join('、')}」`)
      }
      const entries = extractNavigationEntries(sidebar)
      if (entries === undefined || entries.length !== (labels?.length ?? 0)) {
        violations.push('侧栏 `const navigation` 条目解析失败，无法校验两分类 group 归属')
      } else {
        const missingGroup = entries.filter((entry) => entry.group === undefined).map((entry) => entry.label)
        if (missingGroup.length > 0) {
          violations.push(`侧栏导航条目缺少 group 声明：${missingGroup.join('、')}`)
        } else {
          const actualGroups = []
          for (const entry of entries) {
            if (entry.group === null) continue
            const groupLabel = SIDEBAR_GROUP_LABEL_BY_ID[entry.group] ?? entry.group
            const prev = actualGroups.at(-1)
            if (prev === undefined || prev.label !== groupLabel) {
              actualGroups.push({ label: groupLabel, items: [entry.label] })
            } else {
              prev.items.push(entry.label)
            }
          }
          const expectedGroups = contract.sidebar.groups.map((g) => ({ label: g.label, items: g.items }))
          if (JSON.stringify(actualGroups) !== JSON.stringify(expectedGroups)) {
            violations.push(
              `侧栏分组归属与契约不一致：实现=${JSON.stringify(actualGroups)}，契约=${JSON.stringify(expectedGroups)}`,
            )
          }
        }
      }
      if (!sidebar.includes('SidebarNavGroups')) {
        violations.push('侧栏源码未挂载 SidebarNavGroups 组件，两分类导航标题「工作 / 资源」未落地渲染')
      }
    }
    for (const label of [...contract.sidebar.brandRow, ...contract.sidebar.belowDivider]) {
      if (!sidebar.includes(`'${label}'`) && !sidebar.includes(`"${label}"`) && !sidebar.includes(`>${label}<`)) {
        violations.push(`侧栏缺少契约要求的入口「${label}」`)
      }
    }
  }

  // 判据二：禁止词（只扫 kind: 'shell'）。
  for (const item of contract.forbidden) {
    if (item.kind === 'page-union') continue // 带引号的 token 是 Page 联合值，进判据三
    for (const [rel, text] of sources) {
      const lines = text.split('\n')
      const hits = []
      lines.forEach((line, i) => { if (line.includes(item.token)) hits.push(i + 1) })
      if (hits.length > 0) {
        violations.push(
          `禁止词「${item.token}」出现在 ${rel}:${hits.slice(0, 6).join(',')}${hits.length > 6 ? '…' : ''}`
          + `（Stitch 0 命中；${item.decision}）`,
        )
      }
    }
  }

  // 判据三：Page 联合。
  const unionSource = sources.get(contract.pageUnionFile) ?? (() => {
    const text = read(contract.pageUnionFile)
    return text === undefined ? undefined : stripComments(text)
  })()
  if (unionSource === undefined) {
    violations.push(`Page 联合文件读不到：${contract.pageUnionFile}`)
  } else {
    const values = extractPageUnion(unionSource)
    if (values === undefined) {
      violations.push(`${contract.pageUnionFile} 里找不到 \`export type Page =\`——Page 判据失去射程`)
    } else {
      const quoted = contract.forbidden
        .filter((item) => item.kind === 'page-union')
        .map((item) => /^'(.+)'$/.exec(item.token)?.[1])
        .filter((v) => v !== undefined)
      for (const value of quoted) {
        if (values.includes(value)) {
          violations.push(`Page 联合仍含禁止值「${value}」（${contract.pageUnionFile}）——值不退役，分支与测试就会复辟`)
        }
      }
    }
  }

  // 判据四：首页必备词。
  const homeRel = contract.shellFiles.find((rel) => rel.endsWith('desktop-home-content.tsx'))
  const home = homeRel === undefined ? undefined : sources.get(homeRel)
  if (home === undefined) {
    violations.push('契约 shellFiles 里没有 desktop-home-content.tsx，首页必备词无从核对')
  } else {
    for (const item of contract.requiredHomeTokens) {
      if (!home.includes(item.token)) {
        violations.push(`首页缺少契约要求的文字「${item.token}」（${item.frame}，Stitch ${String(item.stitchHits)} 命中）`)
      }
    }
  }

  // 判据七（ADR-0631）：sanbao_ui 彻底解耦守卫——禁止已退役原型文件或运行时耦合词回流。
  if (contract.runtimeDecoupling !== undefined) {
    const { forbiddenFiles = [], scannedFiles = [], forbiddenTokens = [] } = contract.runtimeDecoupling
    for (const rel of forbiddenFiles) {
      if (read(rel) !== undefined) {
        violations.push(`已退役 sanbao_ui 耦合文件不得回流：${rel}（ADR-0631 承接，视觉权威为 Stitch SageOS 2.7）`)
      }
    }
    for (const rel of scannedFiles) {
      const raw = read(rel)
      if (raw === undefined) {
        violations.push(`解耦扫描文件读不到：${rel}`)
        continue
      }
      const clean = stripComments(raw)
      for (const token of forbiddenTokens) {
        if (clean.includes(token)) {
          violations.push(`已退役 sanbao_ui 运行时耦合词「${token}」出现在 ${rel}（ADR-0631）`)
        }
      }
    }
  }

  if (violations.length > 0) return { passed: false, violations }
  return {
    passed: true,
    violations: [],
    note: `壳层 ${sources.size} 个文件对照 Stitch SageOS 2.7 契约：导航 ${contract.sidebar.navigation.length} 项定序一致、`
      + `${String(contract.forbidden.filter((item) => item.kind !== 'page-union').length)} 个壳层禁止词 0 出现、`
      + `${String(contract.forbidden.filter((item) => item.kind === 'page-union').length)} 个 Page 联合禁止值未复辟、`
      + `首页必备词 ${contract.requiredHomeTokens.length} 项在位`
      + `${contract.runtimeDecoupling !== undefined ? '、sanbao_ui 运行时解耦守卫通过' : ''}`,
  }
}
