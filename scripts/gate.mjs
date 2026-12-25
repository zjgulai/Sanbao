#!/usr/bin/env node
/**
 * Sage 门禁入口。退出码即契约（ADR-0014）：
 *   0 = 全部校验通过
 *   1 = 存在失败校验
 *   2 = 用法错误
 *
 * 用法：node scripts/gate.mjs [--scope sage] [--mode quick|full] [--list] [--json] [--require-no-skip]
 *   quick（默认）提交前使用；full 推送前使用（含变更包 typecheck/test，二期接入 git 钩子后启用）。
 *
 * `--require-no-skip` 是**发布前那一次运行**用的开关，两种语义分开说清：
 *   · 日常开发（不加开关）：skip 是宽容的第三态——「射程为空 / 环境读不到」不判红，
 *     否则断网环境里门禁直接不可用；但汇总行会独立成句地点名「未核对 N 项（不是通过）」，
 *     读的人不会把它与「都核对了」混同（P-17 / ADR-0075）。
 *   · 发布前 / 想拿严格结论时（`pnpm run gate:strict`）：skip 一律计为非零退出——
 *     「有一项没核对」不允许被写成「发布面合格」（P-17 的聚合层收口，ADR-0148）。
 */
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { execFileSync, execSync } from 'node:child_process'
import { availableParallelism } from 'node:os'

import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAdrIndex, checkAdrNoteLinks, checkGitignoreWhitelist, checkPinConsistency } from './gates/checks.mjs'
import { checkSageShellPin } from './gates/sage-shell-pin.mjs'
import { checkSageReleaseWorktreeClean } from './gates/sage-release-worktree-clean.mjs'
import { checkSageReleaseEvidence } from './gates/sage-release-evidence.mjs'
import { checkSageProductBoundary, collectSageProductBoundaryFiles } from './gates/sage-product-boundary.mjs'
import { checkSageAppServiceImportFirewall, collectSageAppServiceFiles } from './gates/sage-appservice-import-firewall.mjs'
import { checkSageArchitectureRules, collectSageArchitectureFiles } from './gates/sage-architecture-rules.mjs'
import { checkSageRouteAuthority } from './gates/sage-route-authority.mjs'
import { checkPluginMarketRegistry } from './gates/plugin-market-registry.mjs'
import { checkBaseVersionSingleSource } from './gates/base-version-single-source.mjs'
import { checkSageHookOrder } from './gates/sage-hook-order.mjs'
import { checkPolicyGrantReconcile } from './gates/sage-policy-grant-reconcile.mjs'
import {
  SAGE_PACKAGING_PURE_TEST_COUNT,
  checkSagePackagingContractManifest,
} from './gates/sage-packaging-contracts.mjs'
import { checkSageDataIsolation, collectSageDataIsolationFiles } from './gates/sage-data-isolation.mjs'
import { checkSageBasePathHygiene, collectSageBasePathFiles } from './gates/sage-base-path-hygiene.mjs'
import { ACTIVE_OBSERVER_FILES, checkProbeObserverReachability, collectProbeObserverSources } from './gates/probe-observer-reachability.mjs'
import { checkTestProbeScope } from './gates/test-probe-scope.mjs'
import {
  NORMALIZATION_SCAN_ROOTS,
  checkProfileNormalizationSingleSource,
} from './gates/sage-profile-normalization.mjs'
import { checkServiceConsumption, collectConsumptionFiles } from './gates/service-consumption.mjs'
import { assertRemediationDeclared, computeNotCovered, isCheckActive, renderGateSummary, runGateChecks } from './gates/gate-result.mjs'
import { cleanupStaleAttestationDirs } from './gates/attestation-temp-janitor.mjs'
import {
  LEDGER_REL_PATH,
  checkAdrAgentRecords,
  readBaselineLedger,
} from './gates/adr-agent-records.mjs'

import { checkSageIdleRender } from './gates/sage-idle-render.mjs'

import { checkNodeInterpreter } from './gates/node-interpreter.mjs'

import { checkStitchSurfaceAlignment } from './gates/stitch-surface-alignment.mjs'
import { runStitchBaselineIntegrity } from './gates/stitch-baseline-integrity.mjs'
import { runStitchVisualParity } from './gates/stitch-visual-parity.mjs'
import { checkBillingDesktopReuseAdmission } from './gates/billing-desktop-reuse-admission.mjs'
import {
  checkPitfallsPlaybook,
  PLAYBOOK_BACKLINK_PATHS,
  PLAYBOOK_REL_PATH,
} from './gates/pitfalls-playbook.mjs'
import { checkDocsLinkIntegrity } from './gates/docs-links.mjs'
import { checkManualStorageClaims } from './gates/sage-manual-storage-claims.mjs'
import { checkExpertRegistryAndBundles } from './gates/expert-registry-bundles.mjs'
import { checkLoopCommandPaths, LIVE_CONTRACT_SCOPE } from './gates/loop-command-paths.mjs'
import {
  checkUiTerminology,
  collectTerminologyAssetCopy,
  collectTerminologySkillCopy,
  collectTerminologyFiles,
} from './gates/gate-ui-terminology.mjs'
import { checkCraft27, collectCraftFiles } from './gates/gate-craft-27.mjs'
import { checkIpcSecurity, collectIpcSecurityFiles } from './gates/gate-ipc-security.mjs'
import { checkSkillAndMcpSecurity, collectSkillSecurityFiles } from './gates/gate-skill-and-mcp-security.mjs'
import { checkBundleFootprint, collectBundleFootprintFacts } from './gates/gate-bundle-footprint.mjs'
import { checkZeroTelemetry, collectTelemetryScanFiles, zeroTelemetryObservationPath } from './gates/gate-zero-telemetry.mjs'
import { checkDepsReproducible, collectDepsReproducibleFacts } from './gates/deps-reproducible.mjs'

import { describeTestRunFailure, runNodeArgsAsync, runScript } from './lib/run-script.mjs'
import { nodeCommand } from './lib/real-node.mjs'

let useAsyncSubprocess = false

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODES = ['quick', 'full']
// legacy scope 已随 Tier E 退役：注册表只剩 Sage BASE allowlist，`--scope legacy`
// 落入「未知 scope」拒绝路径，不再静默回落或保留历史门禁。
const SCOPES = ['sage']

/** 校验项注册表：新增校验在此登记，name 会出现在 --list 输出中。 */
const CHECKS = [
  {
    name: 'gate-result-selftest',
    remediation:
      '跑 node --test scripts/gates/gate-result.test.mjs；canonical/legacy 混用、计数不守恒、空射程 pass、throw 或 strict skip 任一反例都必须判红（ADR-0094）',
    run() {
      return runNodeTestFile('scripts/gates/gate-result.test.mjs', '统一 gate result schema 的反向自测失败')
    },
  },
  {
    name: 'sage-gate-scope-selftest',
    serial: true,
    remediation:
      '跑 Sage scope 与 CI workflow 自测；裸 CLI 必须默认 Sage，Sage allowlist / CI 必须显式保持 Sage，CI 不得进入 legacy package，legacy scope 已退役必须被拒绝。',
    run() {
      // 见证类用例必须显式抬高预算（P-21：环境读数不得当成代码缺陷）。strict 见证用例
      // 会把 `--mode full` 的完整 gate 作为真实子进程跑一遍，实测空闲约 197s、高载超 120s；
      // 与 repo-attest-selftest 同一先例，取 20 分钟保证用例自己的判词先于墙钟出现。
      return runNodeTestFiles(
        ['scripts/gate-scope.test.mjs', 'scripts/gates/ci-workflow.test.mjs'],
        'Sage 门禁射程与 CI workflow 自测失败',
        20 * 60 * 1000,
      )
    },
  },
  {
    name: 'pin-consistency',
    remediation: '更新 vendor/dsh-desktop.pin 的 harness-submodule 为实际 HEAD（ADR-0008）',
    run() {
      return checkPinConsistency({
        pinText: readIfExists(join(repoRoot, 'vendor', 'dsh-desktop.pin')),
        submoduleSha: submoduleHead() ?? '<未初始化>',
      })
    },
  },
  {
    name: 'sage-release-worktree-clean',
    strictOnly: true,
    serial: true,
    remediation:
      '按发布计划 B0 核对并提交 apps/sage-shell 的 tracked/untracked 文件；不得用 ignore、reset 或 clean 换取干净读数。',
    run() {
      return checkSageReleaseWorktreeClean(repoRoot)
    },
  },
  {
    name: 'sage-release-worktree-clean-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-release-worktree-clean.test.mjs；未跟踪源码、暂存修改、未暂存修改与缺 Git/Sage 输入必须判红。',
    run() {
      return runNodeTestFile('scripts/gates/sage-release-worktree-clean.test.mjs', '发布工作树判据的反向自测失败')
    },
  },
  {
    name: 'sage-release-evidence',
    remediation:
      '通过 B1-5 真实验收后运行 promote-evidence.mjs 并纳入 current-release-manifest 与全部证据文件；缺输入必须保持失败，不得手工伪造 manifest。',
    run() {
      return checkSageReleaseEvidence(repoRoot)
    },
  },
  {
    name: 'sage-release-evidence-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-release-evidence.test.mjs；缺 manifest、缺文件、hash/tree/source 漂移、非祖先、未跟踪与路径越界必须判红。',
    run() {
      return runNodeTestFile('scripts/gates/sage-release-evidence.test.mjs', '发布证据链门禁反向自测失败')
    },
  },
  {
    name: 'sage-shell-quality',
    serial: true,
    remediation:
      '在 apps/sage-shell 依次修复 typecheck、build、test；本项只验证 Sage 壳。',
    run() {
      return runSageShellQuality()
    },
  },
  {
    name: 'sage-idle-render',
    serial: true,
    // full-only: the measurement needs a real window left alone for 60 s. That is not the shape of
    // a pre-commit gate (P-04), so quick mode answers a typed skip with its reason visible.
    modes: ['full'],
    remediation:
      '跑 node apps/sage-shell/test/support/idle-render-probe.mjs <evidence-dir> <cdp-port> --seconds 60。'
      + '判据只有一条：空闲 60 秒内产品自己发起的 requestAnimationFrame 必须 ≤ 2 次。红了先看读数里的 '
      + '`productFrameStacks`——它点名前 5 个发起帧的调用栈，那就是轮询的落点。'
      + '常见三类：① setInterval/setTimeout 递归里调 rAF；② CSS 动画或 transition 未在空闲时停（animation-play-state）；'
      + '③ 组件用 rAF 自驱状态更新（时钟、进度条、光标闪烁）。'
      + '`styleDelta`/`layoutDelta`/`taskDeltaMs` 只报告不判红：实测 60 秒四轮里 style 读数为 0/92/85/122，'
      + 'productFrames 全为 0，说明这些写入被浏览器合并、没有排帧，把它们设成阈值会让门禁在正确的产品上判红。'
      + '不要为了让本项变绿去调 maxIdleFrames——「空闲无一帧」是不变量，不是可协商的性能目标。',
    run() {
      return checkSageIdleRender({ repoRoot })
    },
  },
  {
    name: 'sage-shell-pin',
    remediation: '把 apps/sage-shell 与 seed 两侧的 @deepseek-ai/* 对齐到同一精确版本；Sage Host IPC lifecycle protocol 独立固定为 v4；FD3/FD4 的六个 framing 常量冻结为既定值——上游 0.2.0 起已删除 wire 参照，改值或改写法须显式同步门禁表与 ADR-0192（ADR-0139 / ADR-0168）',
    run() {
      let trackedFixturePaths = null
      try {
        trackedFixturePaths = execSync('git ls-files apps/sage-shell/test/fixtures/', { cwd: repoRoot, encoding: 'utf8' })
          .split('\n').filter((line) => line !== '')
      } catch {
        trackedFixturePaths = null
      }
      return checkSageShellPin({
        shellManifestText: readRepoText('apps/sage-shell/package.json'),
        seedManifestText: readRepoText('apps/sage-shell/seed/package.json'),
        shellWorkspaceText: readRepoText('apps/sage-shell/pnpm-workspace.yaml'),
        seedWorkspaceText: readRepoText('apps/sage-shell/seed/pnpm-workspace.yaml'),
        protocolText: readRepoText('apps/sage-shell/src/protocol.ts'),
        vendorDesktopManifestText: readRepoText('vendor/dsh-desktop/dsh-plugin-desktop/package.json'),
        seedUserPatchText: readRepoText('apps/sage-shell/seed/cordis.patch.yml'),
        trackedFixturePaths,
        architectureText: readRepoText('docs/architecture.md'),
      })
    },
  },
  {
    name: 'sage-shell-pin-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-shell-pin.test.mjs 看红在哪条：本项必须能说「不」——seed 与壳 devDependencies 任一侧的 range 型 specifier、两侧同名包版本错位、任一侧没有任何 @deepseek-ai/* 依赖、'
      + 'Sage Host IPC lifecycle protocol 不是 v4、冻结 framing 常量被改值或改写表达式（FRAME_MAGIC 等 6 项）、electron 非精确 / 缺失 / 与 dsh-plugin-desktop 不一致、治理三字段缺失或取值非 self/lute/false、'
      + 'seed 用户层声明了 Sage 插件、fixture 掉出 git 跟踪，都必须判红；vendor electron 参照缺失是显式 skip note，不是通过（ADR-0139 / P-02）',
    run() {
      return runNodeTestFile('scripts/gates/sage-shell-pin.test.mjs', '薄壳 pin 判据的反向自测失败')
    },
  },
  {
    name: 'sage-product-boundary',
    remediation:
      'Sage renderer 只能访问固定 `/.sage/*` 合同；移除上游 frontend / Composer / raw stream / 通用 API 消费。'
      + 'ctx.get 只在 apps/sage-shell/src/host/（Cordis 宿主进程）允许，且该消费必须登记在 scripts/gates/sage-service-consumption.json（否则由 sage-service-consumption 判红）；'
      + '其余 src/ 子树一律词法禁 ctx.get。新建 source 文件未暂存时也在本项工作树射程内。',
    run() {
      return checkSageProductBoundary({ files: collectSageProductBoundaryFiles(repoRoot) })
    },
  },
  {
    name: 'sage-product-boundary-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-product-boundary.test.mjs；缺自有 product、上游 token 回流、产品层或 main/appservice/profile 直读 ctx、host 侧消费被误判、Composer/stream 残留或空射程都必须判红。',
    run() {
      return runNodeTestFile('scripts/gates/sage-product-boundary.test.mjs', 'Sage 产品边界判据的反向自测失败')
    },
  },
  {
    name: 'sage-data-isolation',
    remediation:
      '恢复 Sage 独立数据根：apps/sage-shell/src/profile/paths.ts 必须拒绝 ~/.dsh，Host child 只能收到 Sage harnessHome 作为 DSH_HOME，Host 必须校验 active profile，且 Electron 的 userData/sessionData/crashDumps/logs 必须在 ready 前设为 Sage 路径。新建 source 文件未暂存时也在本项工作树射程内。',
    run() {
      return checkSageDataIsolation({ files: collectSageDataIsolationFiles(repoRoot) })
    },
  },
  {
    name: 'sage-data-isolation-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-data-isolation.test.mjs；缺隔离源文件、lute-shell/lute-host/LUTE_SHELL_ 回流、默认 .dsh、继承 DSH_HOME、Host mkdir、未校验 active profile、child argv 漂移或 Electron 存储在 ready 后设置均必须判红。',
    run() {
      return runNodeTestFile('scripts/gates/sage-data-isolation.test.mjs', 'Sage 数据隔离判据的反向自测失败')
    },
  },
  {
    name: 'sage-base-path-hygiene',
    remediation:
      '用 import.meta.url、脚本目录或 git 根动态发现仓根；不得把当前 Sage、旧 iCloud、恢复集或 worktree 绝对路径写回活动入口。legacy Magpie-Horch 只可作为 packaging 兼容输入保留。',
    run() {
      return checkSageBasePathHygiene({ files: collectSageBasePathFiles(repoRoot) })
    },
  },
  {
    name: 'sage-base-path-hygiene-selftest',
    remediation:
      '跑 Sage 路径卫生反例、packaging file: 改写、profile / JEV 动态仓根测试与 bash -n packaging/assemble.sh；本项只校验路径卫生，不执行 DMG 装配。',
    run() {
      return runSageBasePathSelftests()
    },
  },
  {
    name: 'test-probe-scope',
    remediation:
      '把临时探针移出 apps/sage-shell/test/（vitest include=test/**/*.spec.ts(x) 会收集它，于是进全量 suite 与 gate 计数）。探针请放 tmp/probes/（.gitignore 已忽略）；注意 vitest 不收集 include 之外的路径，探针须以纯 node 脚本运行或显式 --config 覆盖 include。',
    run() {
      return checkTestProbeScope({ repoRoot })
    },
  },
  {
    name: 'test-probe-scope-selftest',
    remediation:
      '跑 node --test scripts/gates/test-probe-scope.test.mjs；本项只断言「探针落进测试射程」这一件事，不检查探针的读写副作用，也不检查硬编码机器路径（那是 sage-base-path-hygiene 的射程）。',
    run() {
      return runTestProbeScopeSelftest()
    },
  },
  {
    name: 'probe-observer-reachability',
    remediation: '支持探针注册 webRequest 观察器时，按 ACTIVE_OBSERVER_FILES 核对已登记文件至少一条带正向观察数断言的注册；表外真实注册或未知 webRequest 用法判红并点名文件与行号；注释与字符串不计。只守源码自断言，不能证明 Electron 实际调用回调（P-02）。',
    run() {
      return checkProbeObserverReachability({
        files: collectProbeObserverSources(repoRoot),
        activeObserverFiles: ACTIVE_OBSERVER_FILES,
      })
    },
  },
  {
    name: 'probe-observer-reachability-selftest',
    remediation: '跑 node --test scripts/gates/probe-observer-reachability.test.mjs；缺观察数断言、未知语法、新注册漏登记、唯一有效注册被删、注释诱饵与卸载、具名回调、空扫描面必须各有红绿对照。',
    run() {
      return runNodeTestFile('scripts/gates/probe-observer-reachability.test.mjs', 'probe observer 判据反向自测失败')
    },
  },
  {
    name: 'sage-profile-normalization',
    remediation:
      '安装后归一化必须只有一个实现，且由 materializeProfile 在事务内执行：把 packaging-sage/scripts 下的副本删掉、改为引用 apps/sage-shell/lib/profile/installed-profile-normalization.js，'
      + '并把 normalizeInstalledProfile 调用放在 `await (input.install ?? defaultInstall)(stage)` 之后。'
      + '只在 defaultInstall 里归一化会跳过打包链（它传自己的 install 回调）——那正是 2026-10-22 之前四次复发的形态（ADR-0391）',
    run() {
      return checkProfileNormalizationSingleSource({
        listFiles: () => collectProfileNormalizationSources(),
        // `readIfExists` answers '' for a missing file; this check needs the difference between
        // "absent" and "present but empty" (the retired-file assertion depends on it).
        readFile: (path) => (existsSync(join(repoRoot, path)) ? readFileSync(join(repoRoot, path), 'utf8') : null),
      })
    },
  },
  {
    name: 'sage-profile-normalization-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-profile-normalization.test.mjs 看红在哪条：这条检查必须能对第二份实现、旧打包文件复活、事务内调用被删、调用早于 install、单一家缺失、空射程、以及「只调用不定义」七种情形判红；空射程判 pass 会让它在文件改名后静默失效（P-11）',
    run() {
      return runNodeTestFile(
        'scripts/gates/sage-profile-normalization.test.mjs',
        '安装后归一化单一定义的反向自测失败',
      )
    },
  },
  {
    name: 'sage-assets-generated',
    remediation:
      '运行 node scripts/generate-sage-assets.mjs --check，并按 manifest 修复 Sage 候选资产的字节或元数据漂移；本项不把 blocked release gate 误报为已获批准。',
    run() {
      return runSageAssetsCheck()
    },
  },
  {
    name: 'gitignore-whitelist',
    remediation: '删除 .gitignore 中指向不存在路径的白名单条目（ADR-0013）',
    run() {
      return checkGitignoreWhitelist({
        gitignoreText: readIfExists(join(repoRoot, '.gitignore')),
        exists: (path) => existsSync(join(repoRoot, path)),
      })
    },
  },
  {
    name: 'adr-index',
    remediation: '修正 docs/adr/README.md 索引与 docs/adr/ADR-NNNN.md 文件的一致性（ADR-0015）',
    run() {
      return checkAdrIndex({
        adrFiles: listAdrFiles(),
        indexText: readIfExists(join(repoRoot, 'docs', 'adr', 'README.md')),
      })
    },
  },
  {
    name: 'adr-note-links',
    remediation: '修正 ADR 的「决策记录」链接或在其 Note 正文回引 ADR 编号（ADR-0015）',
    run() {
      return checkAdrNoteLinks({
        adrDocs: listAdrFiles().map((path) => ({ path, text: readIfExists(join(repoRoot, path)) })),
        // 逐篇读该 ADR 自己指向的那篇 Note（不再写死单一路径）。
        readNote: (path) => readIfExists(join(repoRoot, path)),
        exists: (path) => existsSync(join(repoRoot, path)),
      })
    },
  },
  {
    name: 'sage-service-consumption',
    remediation:
      '只核对 apps/sage-shell 的 ctx.get() 与 scripts/gates/sage-service-consumption.json；'
      + 'WT-02D.1 起该 scope 真实为零消费，空登记已显式放行（allowEmptyRegistry），新增任何 ctx.get 消费仍须登记；'
      + '旧 packages 产品线已随 Tier E 退役，不再有 legacy scope 承接其消费漂移。',
    run() {
      const registryRelPath = 'scripts/gates/sage-service-consumption.json'
      return checkServiceConsumption({
        registryText: readRepoText(registryRelPath),
        registryRelPath,
        files: collectConsumptionFiles(repoRoot, ['apps/sage-shell']),
        allowEmptyRegistry: true,
      })
    },
  },
  {
    name: 'sage-service-consumption-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-service-consumption.test.mjs；Sage 扫描不得进入 packages/，独立登记必须与当前壳逐项一致且射程非空。',
    run() {
      return runNodeTestFile('scripts/gates/sage-service-consumption.test.mjs', 'Sage 服务消费隔离自测失败')
    },
  },
  {
    name: 'sage-appservice-import-firewall',
    remediation:
      '移除 apps/sage-shell/src/appservice 内的禁入 import（electron、renderer 实现路径、@deepseek-ai/*、packages/、vendor/、node_modules/）；'
      + '空射程说明 appservice 目录被删，恢复或移除本 gate（WT-02D.0.1 D5 / P-02）。',
    run() {
      const result = checkSageAppServiceImportFirewall({ files: collectSageAppServiceFiles(repoRoot) })
      return {
        passed: result.ok,
        violations: result.violations,
        note: 'scanned apps/sage-shell/src/appservice/**/*.ts for forbidden imports',
      }
    },
  },
  {
    name: 'sage-appservice-import-firewall-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-appservice-import-firewall.test.mjs；禁入 import 命中、空射程或合法类型合同误判红都必须判红。',
    run() {
      return runNodeTestFile('scripts/gates/sage-appservice-import-firewall.test.mjs', 'appservice import firewall 判据的反向自测失败')
    },
  },
  {
    name: 'sage-architecture-rules',
    remediation:
      '按违规行改正 apps/sage-shell/src 的依赖方向：低层不得 import 高层（层表与指名接缝在 scripts/gates/sage-architecture-rules.mjs 的 LAYER_RULES）；'
      + '新增顶层目录先在 LAYER_PREFIXES 登记；值导入环拆成单向；规范原语只在归属模块定义、其余位置改为 import。'
      + 'Host 入口值导入闭包里的模块必须列入 apps/sage-shell/src/profile/layout.ts 的 HOST_LIB_FILES，否则物化后的 profile 缺件、Host 子进程启动即崩（ADR-0550）。'
      + 'LAYER_EXCEPTIONS 只减不增：import 消失后删除条目，新增条目必须另有决策记录（ADR-0549）。'
      + 'src/main 与 src/product/app/desktop 的新文件放进模块子目录；顶层名单与模块目录名在 MODULE_ROSTERS，只减不增（ADR-0560）。',
    run() {
      return checkSageArchitectureRules({ files: collectSageArchitectureFiles(repoRoot) })
    },
  },
  {
    name: 'sage-architecture-rules-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-architecture-rules.test.mjs；反向依赖、type-only 跨层、越过指名接缝、未登记目录、base 层 import、'
      + '值导入环、规范原语重复定义、已退役同义名、Host 运行时闭包缺件、过期豁免与空射程都必须判红，注释与字符串不得误报。',
    run() {
      return runNodeTestFile('scripts/gates/sage-architecture-rules.test.mjs', '架构规则判据的反向自测失败')
    },
  },
  {
    name: 'sage-route-authority',
    remediation:
      '修正 route-authority-matrix.json 与 route-skeleton.ts、composition.ts、appservice-binding.ts、main/app-service.ts、main/index.ts 的事实漂移；'
      + '已登记的 authority violation 是事实状态，不得通过删除或改绿逃避。',
    run() {
      return checkSageRouteAuthority({
        matrixText: readRepoText('apps/sage-shell/src/appservice/route-authority-matrix.json'),
        routeSkeletonText: readRepoText('apps/sage-shell/src/appservice/route-skeleton.ts'),
        compositionText: readRepoText('apps/sage-shell/src/appservice/composition.ts'),
        callerBindingText: readRepoText('apps/sage-shell/src/main/appservice-binding.ts'),
        // app-service.ts was split for the line-count contract (ADR-0429): the service
        // assembly now spans app-service.ts plus the extracted effects/verdicts modules.
        mainAppServiceText: [
          'apps/sage-shell/src/main/app-service.ts',
          'apps/sage-shell/src/main/app-service-effects.ts',
          'apps/sage-shell/src/main/app-service-verdicts.ts',
          'apps/sage-shell/src/main/app-service-inbox-runners.ts',
          'apps/sage-shell/src/main/app-service-options.ts',
        ].map(readRepoText).join('\n'),
        localSystemRunnersText: readRepoText('apps/sage-shell/src/main/local-system-runners.ts'),
        projectionReadAdmissionText: readRepoText('apps/sage-shell/src/appservice/projection-read-admission.ts'),
        hostProcessText: readRepoText('apps/sage-shell/src/main/runtime/host-process.ts'),
        hostEntryText: readRepoText('apps/sage-shell/src/host/index.ts'),
        // index.ts session-satellite wiring was extracted to main-session-satellites.ts
        // for the same line-count contract; the gate sees the assembled main() surface.
        mainIndexText: [
          'apps/sage-shell/src/main/index.ts',
          'apps/sage-shell/src/main/main-session-satellites.ts',
        ].map(readRepoText).join('\n'),
        matterCustodyText: readRepoText('apps/sage-shell/src/main/matter/matter-custody.ts'),
        sessionCoreIdentityText: readRepoText('apps/sage-shell/src/main/session/session-core-identity.ts'),
        actionAuthorityTableText: readRepoText('apps/sage-shell/src/main/authority/action-authority-table.ts'),
        capabilityRegistryProviderText: readRepoText('apps/sage-shell/src/security/capability-registry-provider.ts'),
        sessionPromptPublicationText: readRepoText('apps/sage-shell/src/main/session/session-prompt-publication.ts'),
        sessionPromptTargetText: readRepoText('apps/sage-shell/src/main/session/session-prompt-target.ts'),
        sessionPromptCompatibilityText: readRepoText('apps/sage-shell/src/main/session/session-prompt-compatibility.ts'),
        sessionPromptRegistryText: readRepoText('apps/sage-shell/src/main/session/session-prompt-registry.ts'),
        sessionPromptPreflightText: readRepoText('apps/sage-shell/src/main/session/session-prompt-preflight.ts'),
        sessionPromptPersistenceText: readRepoText('apps/sage-shell/src/main/session/session-prompt-persistence.ts'),
        sessionPromptAttemptStoreText: readRepoText('apps/sage-shell/src/main/session/session-prompt-attempt-store.ts'),
        sessionPromptEvaluationEvidenceText: readRepoText('apps/sage-shell/src/main/session/session-prompt-evaluation-evidence.ts'),
        sessionPromptReverifyText: readRepoText('apps/sage-shell/src/main/session/session-prompt-reverify.ts'),
        sessionPromptDispatchText: readRepoText('apps/sage-shell/src/main/session/session-prompt-dispatch.ts'),
        protectedEffectAdmissionText: readRepoText('apps/sage-shell/src/appservice/protected-effect-admission.ts'),
        sessionPromptPrepareText: readRepoText('apps/sage-shell/src/main/session/session-prompt-prepare.ts'),
        activeMatterSelectionText: readRepoText('apps/sage-shell/src/main/matter/active-matter-selection.ts'),
        sessionTurnCloseText: readRepoText('apps/sage-shell/src/main/session/session-turn-close.ts'),
        sessionSendReconcileText: readRepoText('apps/sage-shell/src/main/session/session-send-reconcile.ts'),
        matterLinkAdmissionText: readRepoText('apps/sage-shell/src/main/matter/matter-link-admission.ts'),
        protocolText: readRepoText('apps/sage-shell/src/protocol.ts'),
        sessionDispatchUnknownText: readRepoText('apps/sage-shell/src/main/session/session-dispatch-unknown.ts'),
        sessionControlCloseText: readRepoText('apps/sage-shell/src/main/session/session-control-close.ts'),
        matterGovernanceAdmissionText: readRepoText('apps/sage-shell/src/appservice/matter-governance-admission.ts'),
        runtimeInventoryCurrencyText: readRepoText('apps/sage-shell/src/main/runtime/runtime-inventory-currency.ts'),
        sageReadoutText: readRepoText('apps/sage-shell/src/main/settings/sage-readout.ts'),
        sessionChannelText: readRepoText('apps/sage-shell/src/main/session/session-channel.ts'),
        sessionChannelFoldText: readRepoText('apps/sage-shell/src/main/session/session-channel-fold.ts'),
        capabilityEntryDerivationText: readRepoText('apps/sage-shell/src/main/runtime/capability-entry-derivation.ts'),
        runtimeInventoryProviderText: readRepoText('apps/sage-shell/src/main/runtime/runtime-inventory-provider.ts'),
        publicationBundleText: readRepoText('apps/sage-shell/src/main/runtime/publication-bundle.ts'),
        authLifecycleAdmissionText: readRepoText('apps/sage-shell/src/appservice/auth-lifecycle-admission.ts'),
      })
    },
  },
  {
    name: 'sage-route-authority-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-route-authority.test.mjs；路由增删、method/provider/classification 漂移、'
      + 'projection-read wrapper/assembly/owner 漂移、runCommand 绕过、CB1 假升级与 mixed unsupported 漂移都必须判红。',
    run() {
      return runNodeTestFile(
        'scripts/gates/sage-route-authority.test.mjs',
        'Sage route authority truth matrix 判据的反向自测失败',
      )
    },
  },
  {
    name: 'sage-hook-order',
    remediation:
      '组件内第一个顶层 return 之后出现 hook 调用 = React #300/#310，树被卸载（P1-T22/P1-T39）。'
      + '跑 node apps/sage-shell/scripts/check-hook-order.mjs 看命中的组件与行号，把 hook 移到 early return 之前或收敛 return 形态；'
      + '不得用改扫描判据、删扫描目录或改输出格式的方式变绿。',
    run() {
      return checkSageHookOrder({ repoRoot })
    },
  },
  {
    name: 'sage-hook-order-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-hook-order.test.mjs；注入违规组件必须红（脚本退出 1 并点名 hook 行）、'
      + '同一 fixture 去掉违规必须绿、退出码与总结行矛盾 / 射程为空 / 总结行格式漂移都必须判红（P-02）。',
    run() {
      return runNodeTestFile('scripts/gates/sage-hook-order.test.mjs', 'hooks 顺序判据的反向自测失败')
    },
  },
  {
    name: 'collaboration-wiring',
    remediation:
      '跑 node --test scripts/gates/collaboration-wiring.test.mjs；这一项守的是真机才暴露的断层：'
      + 'wiring 定义了但没 spread 进 providers（每次写都答 unavailable），'
      + '以及 wiring 返回 committed 信封而 validator 只认 saved（存储已提交但调用方被判失败）。'
      + '两件事单元测试都测不到——注入 port 的测试不能证明 port 被接线。',
    run() {
      return runNodeTestFile(
        'scripts/gates/collaboration-wiring.test.mjs',
        '协作 wiring 与 receipt 形状的接线自测失败',
      )
    },
  },
  {
    name: 'feishu-progress-scripts-selftest',
    remediation:
      '跑 node --test scripts/sync-feishu-progress.test.mjs scripts/notify-feishu-progress.test.mjs；'
      + '伞行必须记「待展开」且不得导入 blocker、integrated 必须优先于 blocked、'
      + '缺分类必须回传给调用方、最后同步 时间戳不得触发全量更新、富文本段数组必须按文本比较、'
      + 'required 分母必须排除伞行与 N/A 行、零 required 时必须走 0.0% 而不是除零。'
      + '这两个脚本一轮只写外部表与群消息、不写仓库文件，所以只能靠单测守住它们的投影语义。',
    run() {
      // runNodeTestFile 只接受单个路径：两个脚本的投影语义各自独立，分开跑才能点名到文件。
      if (useAsyncSubprocess) {
        return Promise.all([
          runNodeTestFile('scripts/sync-feishu-progress.test.mjs', '飞书同步脚本（表投影）的反向自测失败'),
          runNodeTestFile('scripts/notify-feishu-progress.test.mjs', '飞书群推送脚本（消息投影）的反向自测失败'),
        ]).then(([sync, notify]) => (!sync.passed ? sync : notify))
      }
      const sync = runNodeTestFile('scripts/sync-feishu-progress.test.mjs', '飞书同步脚本（表投影）的反向自测失败')
      if (!sync.passed) return sync
      return runNodeTestFile('scripts/notify-feishu-progress.test.mjs', '飞书群推送脚本（消息投影）的反向自测失败')
    },
  },
  {
    name: 'sage-policy-grant-reconcile',
    remediation:
      '运行 node scripts/gates/sage-policy-grant-reconcile.mjs；'
      + '把 ACTION_AUTHORITY_TABLE 顶层键集、provisioning Note 的 grants 样例与 PROJECTION_READ_OPERATIONS 三方对齐。'
      + 'RD-1 的判据是集合而非计数：总数不变的分项漂移（29+10 → 31+8）也必须判红。',
    run() {
      const result = checkPolicyGrantReconcile(repoRoot)
      const counts = result.counts
      // One reconcile pass is one checkable object — the counts below are the reading, not
      // the denominator. `expected` must stay equal to checked + skipped + failed.
      return {
        status: result.passed ? 'pass' : 'fail',
        expected: 1,
        discovered: 1,
        checked: result.passed ? 1 : 0,
        skipped: 0,
        failed: result.passed ? 0 : 1,
        typedSkips: [],
        reason: result.passed
          ? `grant 三方对账通过：表内 ${counts.inTable} + 表外 ${counts.inert} + 读取 ${counts.read} = ${counts.grants}`
          : `grant 三方对账失败：${result.violations.length} 处`,
        violations: result.violations,
        note: `表内 ${counts.table} 条 operation；表外清单 ${result.outOfTable.length} 条（事实，不作断言）`,
      }
    },
  },
  {
    name: 'sage-policy-grant-reconcile-selftest',
    remediation:
      '跑 node --test scripts/gates/sage-policy-grant-reconcile.test.mjs；'
      + '缺失 grant、重复 grant、读取类别翻转、旧分项 29+10、凭空 read grant 与不可解析样例都必须判红。',
    run() {
      return runNodeTestFile(
        'scripts/gates/sage-policy-grant-reconcile.test.mjs',
        'grant 三方对账的反向自测失败',
      )
    },
  },
  {
    name: 'sage-packaging-contract-manifest',
    remediation:
      '运行 node --test scripts/gates/sage-packaging-contracts.test.mjs；packaging-sage 的机器发现测试入口必须全部登记且唯一归入 pure/platform/input/live。',
    run() {
      return checkSagePackagingContractManifest(repoRoot)
    },
  },
  {
    name: 'sage-packaging-contracts',
    remediation:
      '运行 pnpm run test:packaging-sage；默认只执行 pure 合同，不得调用 producer/assemble/真实 signing/DMG/live acceptance 或读取 staging/input。',
    run() {
      return runSagePackagingContractTests()
    },
  },
  {
    name: 'sage-packaging-contracts-selftest',
    remediation:
      '运行 node --test scripts/gates/sage-packaging-contracts.test.mjs；新增未登记测试、重复登记、未知层级或把 input/platform 测试伪装成 pure 必须判红。',
    run() {
      return runNodeTestFile(
        'scripts/gates/sage-packaging-contracts.test.mjs',
        'Sage packaging 测试分母与 quick 射程反向自测失败',
      )
    },
  },
  {
    name: 'adr-agent-records',
    remediation:
      '账本是**派生面**，源永远是 docs/adr/ADR-NNNN.md——不一致时不要手工改账本，重新生成：node scripts/gates/adr-agent-records.mjs --write。若红在「ADR 没有决策块」，就在该 ADR 的正文里补一节 `## 机器可读决策` + ```json 围栏（decisions 非空数组，每项含非空 id 与非空 text，可选 constraints）。若红在「新加进 legacyWithoutDecisions」，那是历史豁免，只减不增——不许把新编号塞进去，补决策块（ADR-0122）',
    run() {
      let ledger = null
      const text = readIfExists(join(repoRoot, LEDGER_REL_PATH))
      if (text !== '') {
        try {
          ledger = JSON.parse(text)
        } catch {
          ledger = null
        }
      }
      return checkAdrAgentRecords({ repoRoot, ledger, baseline: readBaselineLedger(repoRoot) })
    },
  },
  {
    name: 'adr-agent-records-selftest',
    remediation:
      '跑 node --test scripts/gates/adr-agent-records.test.mjs 看红在哪条：本项必须能说「不」——射程为空、账本读不出来、新 ADR 无决策块、账本落后/超前于源、title·status·decisions 与源不一致、把新编号塞进 legacyWithoutDecisions、豁免里的幽灵编号，都必须判红；「只有标题没有围栏」「围栏没闭合」「decisions 是空数组」三种「看起来有块其实没有」的形态必须判为缺失（这三条正是任何粗糙实现会静默放过的）；豁免能变短（补块后自动移出）与生成器幂等必须成立（ADR-0122 / P-02 / P-15）',
    run() {
      return runNodeTestFile(
        'scripts/gates/adr-agent-records.test.mjs',
        'ADR 决策账本门禁的反向自测失败',
      )
    },
  },
  {
    name: 'pitfalls-playbook',
    remediation:
      '按 docs/pitfalls-playbook.md 头部写明的契约补齐：每条 `## P-NN · 标题` 必须有「症状 / 根因类 / 已落地机制 / 下一版默认动作」四段；「已落地机制」必须点名真实存在的 `gate:<名字>`（见 node scripts/gate.mjs --list）或 `script:<路径>`——机制没有名字就等于自我安慰；编号自 P-01 起连续；正文相对链接可达（**逐字引用的坏链写进行内代码或代码块即可**——「哪段文字算链接」与 docs-link-integrity 共用同一份实现，不会因为没有第二份拷贝而冤枉引用缺陷原文的条目）；且 AGENTS.md 与 docs/README.md 都必须链接本账（没入口的总账等于不存在）',
    run() {
      return checkPitfallsPlaybook({
        playbookText: readIfExists(join(repoRoot, PLAYBOOK_REL_PATH)),
        // 注册表的**实时**名字列表：条目点名一个被改名或删掉的门禁，当场红灯。
        gateNames: CHECKS.map((check) => check.name),
        fileExists: (path) => existsSync(join(repoRoot, path)),
        backlinkTexts: Object.fromEntries(
          PLAYBOOK_BACKLINK_PATHS.map((path) => [path, readIfExists(join(repoRoot, path))]),
        ),
      })
    },
  },
  {
    name: 'sage-manual-storage-claims',
    remediation: '核对 docs/product/product-manual-sage-user-guide-and-closure-roadmap-stable.md 中标为 [可用] 的 $SAGE_ROOT 路径是否在 apps/sage-shell/src 中有真实实现证据',
    run() {
      const manualPath = join(repoRoot, 'docs', 'product', 'product-manual-sage-user-guide-and-closure-roadmap-stable.md')
      // Storage evidence may live in any main-side module — side-chats persists through
      // main-session-satellites.ts, billing/graph/inbox/memory through their own stores. Scan
      // the whole src tree, same as scripts/gates/sage-manual-storage-claims.mjs.
      const srcRoot = join(repoRoot, 'apps', 'sage-shell', 'src')
      const chunks = []
      const visit = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name)
          if (entry.isDirectory()) visit(full)
          else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) chunks.push(readFileSync(full, 'utf8'))
        }
      }
      visit(srcRoot)
      const res = checkManualStorageClaims({
        manualText: readIfExists(manualPath) ?? '',
        sourceText: chunks.join('\n'),
      })
      return {
        passed: res.ok,
        note: 'verified [可用] $SAGE_ROOT storage paths in user manual against sage-shell source',
        violations: res.violations,
      }
    },
  },
  {
    name: 'expert-registry-bundles',
    remediation:
      '运行 node scripts/experts/build-expert-registry.mjs --check 与 node scripts/experts/build-skill-bundles.mjs --check；修复 expert-registry.json（12 处语义字段、MGT 12/12 sourceRefs、display_* 隔离、source_snapshot）或 expert-skill-bundles.ts（supply∩RA=251/251、生成器一致性、MGT coreSkills 为空）（ADR-0431）',
    run() {
      return checkExpertRegistryAndBundles()
    },
  },
  {
    name: 'base-version-single-source',
    remediation:
      '基座版本只有一个家：apps/sage-shell/package.json 的 @deepseek-ai/dsh-* pin。同步编辑 src/base/dsh-peer-version.ts 镜像与 assets/plugin-market/plugin-market-registry.json 的 harnessPeerVersion；代码内一律 import SAGE_DSH_PEER_VERSION 并插值（ADR-0571）',
    run() {
      return checkBaseVersionSingleSource()
    },
  },
  {
    name: 'plugin-market-registry',
    remediation:
      '运行 node scripts/plugin-market/build-plugin-market-registry.mjs --check；修复 plugin-market-registry.json（schema/pinned peer/枚举/installSpec allowlist/peerNote/官方 experimental spec）或重跑 --write 同步 plugin-market-registry.generated.ts；卡片内容只能由 registry 驱动（ADR-0477）',
    run() {
      return checkPluginMarketRegistry()
    },
  },
  {
    name: 'plugin-market-registry-selftest',
    remediation:
      '跑 node --test scripts/gates/plugin-market-registry.test.mjs；schema/pin/catalog 漂移、重复 id、非法 installSpec、缺 peerNote、空 tier 与手改 projection 六类变异都必须判红（ADR-0477）',
    run() {
      return runNodeTestFile(
        'scripts/gates/plugin-market-registry.test.mjs',
        'plugin-market registry 门禁反向自测失败',
      )
    },
  },
  {
    name: 'expert-registry-bundles-selftest',
    remediation:
      '跑 node --test scripts/gates/expert-registry-bundles.test.mjs；确保 12 处手改漂移、MGT sourceRefs 越界、display_* 泄露、supply∩RA 缺口与 bundle 手改五类变异都能被门禁拦截（ADR-0431）',
    run() {
      return runNodeTestFile(
        'scripts/gates/expert-registry-bundles.test.mjs',
        '53 席专家注册表与技能包派生门禁反向自测失败',
      )
    },
  },
  {
    name: 'pitfalls-playbook-selftest',
    remediation:
      '跑 node --test scripts/gates/pitfalls-playbook.test.mjs 看红在哪条：总账校验必须能说「不」。缺段/空段/跳号/重号/链接不可达/缺入口各有一条反例，重点是「恒真桩突变」——把每条机制换成「有门禁守着」这类永远成立的免责话，校验必须失效；链接那半另有一对用例（行内代码里逐字引用的坏链不得判红、同段里真实的坏链仍必须判红——那条钉子防的是把「跳过行内代码」做成「跳过一切」）；只会判绿的清单校验比没有校验更坏（P-02 / P-03 / P-07）',
    run() {
      return runNodeTestFile('scripts/gates/pitfalls-playbook.test.mjs', '总账校验的反向自测失败')
    },
  },
  {
    name: 'docs-link-integrity',
    remediation:
      '按报错里的「链接 → 解析后的路径」改正层级：相对链接以**本文件所在目录**为基准。最常见的一种是 Note（住在 docs/notes/<lifecycle>/<class>/ 下）指向 docs/adr/ 的 ADR 时写成两层上溯——正确的三层是 ../../../adr/ADR-00XX.md；写错时它不会「点不开」，而是把「没有依据」伪装成「有依据」。代码块与行内代码里的链接不校验（模板占位符与示例不算链接）',
    run() {
      return checkDocsLinkIntegrity({
        docs: collectDocFiles(),
        fileExists: (path) => existsSync(join(repoRoot, path)),
      })
    },
  },
  {
    name: 'docs-link-integrity-selftest',
    remediation:
      '跑 node --test scripts/gates/docs-links.test.mjs 看红在哪条：文档链接校验必须能说「不」（层级少写一层要判红并报出解析后的错误路径），也必须不误报（代码块模板占位符、行内代码示例、外链、页内锚点、带锚点的相对链接都不该判红）——会误报的校验很快会被当成噪声关掉（P-02）；「哪段文字算链接」这条规则与 pitfalls-playbook 共用 `scripts/gates/checks.mjs` 的 `collectDocLinks`，本用例是它唯一的钉子（把规则改回「不跳行内代码」，这里必须红）',
    run() {
      return runNodeTestFile('scripts/gates/docs-links.test.mjs', '文档链接校验的反向自测失败')
    },
  },
  {
    name: 'loop-command-paths',
    remediation:
      '按报错改执行合同里的命令：`node <path>` 解析后的路径必须真实存在（注意 `cd <子包> && node scripts/x.mjs` 是相对子包，不是仓根）；`pnpm run <name>` 必须在对应 package.json 的 scripts 里；文档里不得出现 /Users/<name>/ 这类机器绝对路径——用 `git rev-parse --show-toplevel` 或脚本自身位置定位仓根。'
      + '本项存在的原因：LOOP.md §3 的判者命令曾指向一个作者机器上的绝对目录与 tools/verify_ticket.mjs，两者都不存在（脚本实际在 scripts/design-loop/），于是这套 loop 唯一的独立验收环节跑不起来，而合同看上去完整——P-01 的形态。'
      + '射程只含活合同（LIVE_CONTRACT_SCOPE），不含 docs/superpowers/plans 等历史证据：放开到全仓时误报 794 条/1060 篇，抽样后绝大部分是历史计划里的「当时怎么跑」，会误报的校验很快被当成噪声关掉（P-02 同族）',
    run() {
      const docs = LIVE_CONTRACT_SCOPE
        .filter((p) => existsSync(join(repoRoot, p)))
        .map((p) => ({ path: p, text: readFileSync(join(repoRoot, p), 'utf8') }))
      const scriptExists = (rel) => existsSync(join(repoRoot, rel))
      const pkgCache = new Map()
      const packageScriptsFor = (scope) => {
        if (pkgCache.has(scope)) return pkgCache.get(scope)
        const pkgPath = scope ? join(repoRoot, scope, 'package.json') : join(repoRoot, 'package.json')
        let scripts = null
        try {
          scripts = Object.keys(JSON.parse(readFileSync(pkgPath, 'utf8')).scripts ?? {})
        } catch {
          scripts = null
        }
        pkgCache.set(scope, scripts)
        return scripts
      }
      // Legacy shape only: the aggregate layer fills expected/discovered/checked and validates
      // the pair. Supplying `skipped: 0` here made it fail as "legacy skipped must be boolean".
      return checkLoopCommandPaths({ docs, scriptExists, packageScriptsFor })
    },
  },
  {
    name: 'loop-command-paths-selftest',
    remediation:
      '跑 node --test scripts/gates/loop-command-paths.test.mjs 看红在哪条：本项必须能说「不」（不存在的脚本、不存在的 package script、机器绝对路径都要判红），也必须不误报（`cd 子包 && node scripts/x.mjs` 要按子包解析、正文里的提及不算命令、历史证据目录不在射程内）。'
      + '会误报的校验很快会被当成噪声关掉，那比没有校验更坏（P-02 同族）；空射程与取不到 package.json 都必须判红，否则本项会真空绿',
    run() {
      return runNodeTestFile('scripts/gates/loop-command-paths.test.mjs', '执行合同命令路径校验的反向自测失败')
    },
  },
  {
    name: 'verify-ticket-selftest',
    remediation:
      '跑 node --test scripts/design-loop/verify_ticket.test.mjs 看红在哪条：判者（设计 loop 唯一的独立验收环节）必须能说「不」——'
      + '参数缺值要判红（原先静默退回 cwd，会对着错误的仓跑完并给读数）；汇总行读不到要判红（原先 total>0 把「没跑到」当「跑过」）；'
      + '全量套件跳过数超基线要判红（把跑不过的断言改 it.skip 曾能换绿灯）；gate 聚合行只认汇总行（未锚定正则加 .pop() 会取到单门禁行）；'
      + '变异探针退出码 2 不算抓住（那是仪器自身失败，含被信号杀死）；变异目标不许是本票 spec / test 下 / 含 ..（改断言不算抓住变异）；'
      + '还原失败必须留 FAIL 行（原先静默吞掉，工作树带着突变体继续活）；只有自报项时必须 exit 1（ADR-0394 D4：no-machine-evidence 不计入绿到可审）',
    run() {
      return runNodeTestFile('scripts/design-loop/verify_ticket.test.mjs', '判者的反向自测失败')
    },
  },
  {
    name: 'node-interpreter',
    remediation: '开发脚本起子进程一律走 scripts/lib/real-node.mjs 的 nodeCommand()——process.execPath 在 pnpm 下是宿主 Electron，子进程会「退出码 0 且没有输出」（ADR-0040）',
    run() {
      return checkNodeInterpreter({ repoRoot })
    },
  },
  {
    name: 'billing-desktop-reuse-admission',
    remediation: '核对 BR-01 冻结来源、60/229 分母、逐帧责任与状态、素材路径和权利依据；不得用 demo、暂缓页或设计板冒充产品就绪。准入通过不证明产品运行。',
    run() {
      return checkBillingDesktopReuseAdmission({ repoRoot })
    },
  },
  {
    name: 'billing-desktop-reuse-admission-selftest',
    remediation: '跑 node --test scripts/gates/billing-desktop-reuse-admission.test.mjs；遗漏、重复、分母伪缩、假验收与许可缺失必须判红。',
    run() {
      return runNodeTestFile('scripts/gates/billing-desktop-reuse-admission.test.mjs', 'BR-01 离线准入反向自测失败')
    },
  },
  {
    name: 'stitch-surface-alignment',
    remediation:
      '桌面壳层（desktop-sidebar-shell / desktop-home-content / desktop-composer / page）必须与 '
      + 'docs/specs/2026-12-12-stitch-27-surface-contract.json 一致：侧栏 navigation 定序逐项相同，'
      + 'forbidden 词（编程/通用 mode-tabs、站点、运行模式、工作区待接入、运行模式未知、模型凭据、对话就绪条件、从熟悉的同事开始）'
      + '不得出现在非注释源码，Page 联合不得含禁止值，首页必须含契约里的必备词。'
      + '红了就删渲染分支、退役 Page 值、改钉住这些文字的测试——不得把词加回契约换绿'
      + '（ADR-0438 D3/D4、ADR-0448；期望值只来自契约，不从实现生成，否则回到 all-pages-sweep 从实现抄清单的假绿形态，P-02）',
    run() {
      return checkStitchSurfaceAlignment({ repoRoot })
    },
  },
  {
    name: 'ui-terminology',
    remediation:
      '卖家可见主文案清零 MCP / BVS / design_only / Playbook / Host / DSH / Harness / Provider / generation / '
      + 'requestId / connectionId / data_achieve / Apify（C4 / A3 / WP13.4）。改写文案为卖家语言：'
      + '「添加 MCP」→「添加连接」，协议微标改「标准工具连接 / 接口连接 / 消息回调」。'
      + '技术标识只许进 data-reason 属性或默认折叠的诊断区（[data-tech-detail="true"] / .sage-tech-detail-flat）。'
      + '不得把词加回白名单换绿——代码标识符、IPC 通道名、路径与测试文件已在白名单内。',
    run() {
      const assetCopy = collectTerminologyAssetCopy(repoRoot)
      const skillCopy = collectTerminologySkillCopy(repoRoot)
      return checkUiTerminology({
        files: collectTerminologyFiles(repoRoot),
        assets: [...assetCopy.fragments, ...skillCopy.fragments],
        assetIssues: [...assetCopy.issues, ...skillCopy.issues],
      })
    },
  },
  {
    name: 'craft-27',
    remediation:
      'Craft v2.7 五条硬红线里静态可判的四条：禁用态清零 opacity-40/50 类名与 opacity: 0.4 / 0.5 数值'
      + '（代码用 var(--sage-disabled) 底 + var(--sage-disabled-text) 文本，其值必须等于同表面的 raised / faint；'
      + '明暗文本对比度 >= 4.5:1 由 stitch-27-disabled-contrast.spec.ts 守，本项不测对比度）；不引入 CSS @layer；'
      + 'sharp-electric 浅色 #ffffff 上严禁 #c6f432 作文字或细线；中性灰禁用 color-mix(in oklch, …)，改 oklab。',
    run() {
      return checkCraft27({ files: collectCraftFiles(repoRoot) })
    },
  },
  {
    name: 'ipc-security',
    remediation:
      '文件写/删 IPC 路由必须经 main/security/path-jail.js 的 assertSafePath 保护（LobsterAI CVE-2026-108156）；'
      + '触及代理环境变量的写操作必须经 resolveProxyForUrl / parseChromiumProxyString。'
      + '内部 store 的固定路径写入与出站 SSRF 不在本项射程。',
    run() {
      return checkIpcSecurity({ files: collectIpcSecurityFiles(repoRoot) })
    },
  },
  {
    name: 'wave0-gates-selftest',
    remediation:
      '跑 node --test scripts/gates/gate-wave0-selftest.test.mjs 看红在哪条：三个 Wave 0 门禁的每个判据都要有正例与反例，'
      + '空射程必须判红而不是报通过；data-reason 属性、折叠诊断区、代码标识符、IPC 通道名、路径与注释不得误报。',
    run() {
      return runNodeTestFile('scripts/gates/gate-wave0-selftest.test.mjs', 'Wave 0 三个门禁判据的反向自测失败')
    },
  },
  {
    name: 'stitch-surface-alignment-selftest',
    remediation:
      '跑 node --test scripts/gates/stitch-surface-alignment.test.mjs 看红在哪条：本项必须能说「不」——'
      + '侧栏多出 mode-tabs 必须判红、composer 多一枚「工作区待接入」chip 必须判红并点名行号、Page 联合多一个禁止值必须判红、'
      + '定序颠倒必须判红、缺契约入口必须判红、首页缺必备词必须判红、契约混进 figmaHits≠0 的禁止词必须判红（契约自洽）、'
      + '契约或壳层文件消失必须判红而不是报通过（P-02）、禁止词只在注释里不得误报（P-03）',
    run() {
      return runNodeTestFile('scripts/gates/stitch-surface-alignment.test.mjs', 'Stitch 壳层对齐判据的反向自测失败')
    },
  },
  {
    name: 'stitch-baseline-integrity',
    remediation:
      'Stitch SageOS 2.7 视觉基线完整性：索引 docs/specs/stitch-27-baseline-index.json 必须可达且形状正确；'
      + 'PIN（项目 id / 端点 / designMd sha / 归一化口径版本 / 屏数 135）必须与门禁常量一致；'
      + '每屏落盘的 raw HTML 必须存在且字节与 sha256 与索引相符；门禁现场重算归一化，其 sha256 必须与索引相符且幂等；'
      + '基线目录与索引登记必须双向相等（多一个或少一个都判红）；索引与资产里不得出现 API key / 本机绝对路径 / file:// / ~/。'
      + '红了先分清两类：① 内容漂移（重新拉基线并复核差异）；② 期望值被换（索引或 PIN 被动过）。'
      + '不得通过改 PIN、删屏或放宽断言来取得绿灯（P-01 / P-02）',
    run() {
      return runStitchBaselineIntegrity({ repoRoot })
    },
  },
  {
    name: 'stitch-baseline-integrity-selftest',
    remediation:
      '跑 node --test scripts/gates/stitch-baseline-integrity.test.mjs 看红在哪条：本项必须能说「不」——'
      + '索引读不到 / JSON 坏掉 / screens 为空必须判红（空射程不得像全绿）；'
      + '屏数偏离 PIN、归一化口径版本被改、designMd 指纹被改必须判红；'
      + '单个资产被改 1 字节只能红那一个屏（不得牵连其余）；资产缺失与目录多出未登记 HTML 都必须判红；'
      + 'counts 状态桶与屏数不守恒必须判红；索引或资产里出现 API key 形状 / 本机绝对路径必须判红；'
      + 'normalizedSha256 被改成 raw 的哈希必须判红（证明归一化真的做了事）',
    run() {
      return runNodeTestFile('scripts/gates/stitch-baseline-integrity.test.mjs', 'Stitch 基线完整性判据的反向自测失败')
    },
  },
  {
    name: 'stitch-visual-parity',
    remediation:
      'T-09/T-10 离线证据与验收契约：docs/specs/stitch-27-viewport-manifest.json 必须与基线索引 135 屏双向一致（缺/多都红），13 页 suite 与出货壳层 sweepPages 一致；'
      + '每屏 viewport 必须等于索引 viewport；viewports 汇总桶必须与现场一致且合计 135；'
      + 'contract.status 必须在允许集合内且 counts 各桶与现场一致；'
      + '全量基准渲染读数必须覆盖 135 屏、源摘要等于 rawSha256、尺寸/sha256/bytes 合法且 counts.failed=0；'
      + '5 屏试点与 13 页实机证据 summary 必须覆盖固定 suite 全量、每张 PNG 真实存在且 sha256/bytes/尺寸一致、compare grid=12 threshold=0.9 冻结、verdict↔退出码一致、'
      + 'compare 区域计数/路径与 summary 完全一致、createdAt 合法；'
      + 'T-10：仅 appPageMatch=exact 的读数构成状态验收；verified 必须有最近有效 passed 读数（page/approximate 不构成验收），waived 必须有 waiver.owner/reason 与已有 decisionRef，contract.verdict 必须等于最近有效读数 verdict。'
      + '红了先查证据漂移还是索引/台账被改，不得改 summary 或删屏换绿（P-01 / P-02）',
    run() {
      return runStitchVisualParity({ repoRoot })
    },
  },
  {
    name: 'stitch-visual-parity-selftest',
    remediation:
      '跑 node --test scripts/gates/stitch-visual-parity.test.mjs 看红在哪条：本项必须能说「不」——'
      + 'manifest 缺失 / 少屏 / 多屏 / 视口不符 / 汇总桶不守恒、contract.status 非法或桶不符、'
      + '全量基准渲染缺屏/源摘要失效/尺寸或 sha 非法、固定 suite 分母删页/改页、PNG 缺失/篡改、compare grid/threshold 漂移/区域计数不符/退出码与 verdict 错配、createdAt 缺失或未来、'
      + 'T-10 verified 缺 exact passed 读数 / page 与 approximate 不构成验收 / pending 不强制晋级 / waived 缺 owner 签字或决定记录 / contract.verdict 不一致'
      + '都必须判红',
    run() {
      return runNodeTestFile('scripts/gates/stitch-visual-parity.test.mjs', 'Stitch 视觉对比契约判据的反向自测失败')
    },
  },
  {
    name: 'visual-fidelity-selftest',
    remediation:
      '跑 node --test scripts/visual-fidelity/compare.test.mjs：视觉对比器必须有区分力。'
      + '同图自比必须绿、1 LSB 差必须绿、整屏纯色必须标 flat 且不给 1.000；'
      + '换主导色 / 水平位移（grid=4）/ alpha 变化必须红；尺寸不符、非 PNG、截断 IDAT、'
      + '缺阳性对照、阳性对照无区分力必须 invalid（退 2 而不是绿）。'
      + '红了先分清是仪器坏了还是图真的不同——不要靠放宽阈值换绿（P-02）',
    run() {
      return runNodeTestFile('scripts/visual-fidelity/compare.test.mjs', '视觉对比器判据的反向自测失败')
    },
  },
  {
    name: 'skill-and-mcp-security',
    remediation:
      '扫描 assets/experts 下全部 SKILL.md 与技能脚本的四层静态安全红线（零宽/Bidi 控制字符与 HTML 注释提示注入、'
      + '禁入 $SAGE_ROOT/connectors / secrets.sealed / Keychains / .ssh/id_* / ../ 路径、child_process.exec / execSync / eval / new Function / 169.254.169.254 / 裸公网 IP 外传、包路径穿越）；空射程必判红（ADR-0666 / P-02）。',
    run() {
      return checkSkillAndMcpSecurity({ files: collectSkillSecurityFiles(repoRoot) })
    },
  },
  {
    name: 'skill-and-mcp-security-selftest',
    remediation:
      '跑 node --test scripts/gates/gate-skill-and-mcp-security.test.mjs；基线非空通过、空射程判红以及四层静态投毒反例都必须判红（ADR-0666）。',
    run() {
      return runNodeTestFile('scripts/gates/gate-skill-and-mcp-security.test.mjs', '技能静态 AST 投毒与 MCP 安全门禁反向自测失败')
    },
  },
  {
    name: 'bundle-footprint',
    remediation:
      '核对 apps/sage-shell 与根 package.json 的运行时依赖白名单、tracked/packaged lib 的 .map 泄露、'
      + '悬空 node_modules/.bin 软链，以及 latest-mac.json 与 packaging-sage/product.json 的版本/https/'
      + 'sha256 一致性和本机 release zip 字节哈希（SAGE-W5-04 / DA-10）。',
    run() {
      return checkBundleFootprint(collectBundleFootprintFacts(repoRoot))
    },
  },
  {
    name: 'bundle-footprint-selftest',
    remediation:
      '跑 node --test scripts/gates/gate-bundle-footprint.test.mjs；基线通过，新增依赖/空 version/'
      + 'http 地址/错误 sha256/zip 哈希不符/源码 map/悬空 bin 软链任一漂移都必须判红（SAGE-W5-04）。',
    run() {
      return runNodeTestFile('scripts/gates/gate-bundle-footprint.test.mjs', '体积与 DA-10 更新流门禁自测失败')
    },
  },
  {
    name: 'zero-telemetry',
    remediation:
      '扫描 apps/sage-shell/src 与已构建桌面 bundle：不得出现分析/遥测域名或遥测 SDK 引用；'
      + '并读取真实 Electron 30s 冷启动探针产出的观察 JSON（缺失、空观察、静置不足 30s 或命中遥测域名均判红，SAGE-W5-04 / P-02）。',
    run() {
      return checkZeroTelemetry({
        files: collectTelemetryScanFiles(repoRoot),
        observationPath: zeroTelemetryObservationPath(repoRoot),
      })
    },
  },
  {
    name: 'zero-telemetry-selftest',
    remediation:
      '跑 node --test scripts/gates/gate-zero-telemetry.test.mjs；基线通过，空射程、分析域名、'
      + 'SDK 引用与冷启动遥测请求反例都必须判红（SAGE-W5-04）。',
    run() {
      return runNodeTestFile('scripts/gates/gate-zero-telemetry.test.mjs', '零遥测门禁自测失败')
    },
  },
  {
    name: 'deps-reproducible',
    remediation:
      '把根 pnpm-lock.yaml 纳入版本控制（.gitignore 加 !/pnpm-lock.yaml 并 git add），'
      + '且保持与根 package.json 一致：改依赖后重生成锁文件，不得含机器绝对路径、'
      + '逃出仓库根的 file:/link: 目标或跨字段重复声明（ADR-0055 / D-80）。',
    run() {
      return checkDepsReproducible(collectDepsReproducibleFacts(repoRoot))
    },
  },
  {
    name: 'deps-reproducible-selftest',
    remediation:
      '跑 node --test scripts/gates/deps-reproducible.test.mjs；基线通过，未跟踪/缺失锁文件、'
      + 'specifier 漂移、机器绝对路径、逃出仓库根与重复声明任一反例都必须判红（ADR-0055 / D-80）。',
    run() {
      return runNodeTestFile('scripts/gates/deps-reproducible.test.mjs', '根依赖可复现门禁自测失败')
    },
  },
]

// Sage BASE 的射程是显式 allowlist：注册表已只剩 Sage 检查，legacy scope 退役。
// 任何删名/改名都会由 checksForScope() 响亮报错，不能静默缩小分母。
const SAGE_CHECK_NAMES = Object.freeze([
  'gate-result-selftest',
  'sage-gate-scope-selftest',
  'node-interpreter',
  'pin-consistency',
  'sage-release-worktree-clean',
  'sage-release-worktree-clean-selftest',
  'sage-release-evidence',
  'sage-release-evidence-selftest',
  'sage-shell-quality',
  'sage-idle-render',
  'sage-shell-pin',
  'sage-shell-pin-selftest',
  'sage-product-boundary',
  'sage-product-boundary-selftest',
  'sage-data-isolation',
  'sage-data-isolation-selftest',
  'sage-base-path-hygiene',
  'sage-base-path-hygiene-selftest',
  'test-probe-scope',
  'test-probe-scope-selftest',
  'probe-observer-reachability',
  'probe-observer-reachability-selftest',
  'sage-profile-normalization',
  'sage-profile-normalization-selftest',
  'sage-assets-generated',
  'gitignore-whitelist',
  'adr-index',
  'adr-note-links',
  'sage-service-consumption',
  'sage-service-consumption-selftest',
  'sage-appservice-import-firewall',
  'sage-appservice-import-firewall-selftest',
  'sage-architecture-rules',
  'sage-architecture-rules-selftest',
  'sage-route-authority',
  'sage-route-authority-selftest',
  'sage-hook-order',
  'sage-hook-order-selftest',
  'sage-policy-grant-reconcile',
  'sage-policy-grant-reconcile-selftest',
  'collaboration-wiring',
  'feishu-progress-scripts-selftest',
  'sage-packaging-contract-manifest',
  'sage-packaging-contracts',
  'sage-packaging-contracts-selftest',
  'adr-agent-records',
  'adr-agent-records-selftest',
  'docs-link-integrity',
  'docs-link-integrity-selftest',
  'loop-command-paths',
  'loop-command-paths-selftest',
  'verify-ticket-selftest',
  'pitfalls-playbook',
  'pitfalls-playbook-selftest',
  'sage-manual-storage-claims',
  'expert-registry-bundles',
  'expert-registry-bundles-selftest',
  'base-version-single-source',
  'plugin-market-registry',
  'plugin-market-registry-selftest',
  'billing-desktop-reuse-admission',
  'billing-desktop-reuse-admission-selftest',
  'stitch-surface-alignment',
  'stitch-surface-alignment-selftest',
  'stitch-baseline-integrity',
  'stitch-baseline-integrity-selftest',
  'stitch-visual-parity',
  'stitch-visual-parity-selftest',
  'visual-fidelity-selftest',
  'ui-terminology',
  'craft-27',
  'ipc-security',
  'wave0-gates-selftest',
  'skill-and-mcp-security',
  'skill-and-mcp-security-selftest',
  'bundle-footprint',
  'bundle-footprint-selftest',
  'zero-telemetry',
  'zero-telemetry-selftest',
  'deps-reproducible',
  'deps-reproducible-selftest',
])

export function checksForScope(scope) {
  const byName = new Map(CHECKS.map((check) => [check.name, check]))
  const missing = SAGE_CHECK_NAMES.filter((name) => !byName.has(name))
  if (missing.length > 0) {
    throw new Error(`Sage gate allowlist 指向不存在的检查：${missing.join('、')}`)
  }
  // 反方向同样响亮（ADR-0571 旁证）：注册了对象却没进 allowlist 时它永远跑不到——
  // 「写了但从没跑到」正是总账 P-02。base-version-single-source 引入当天即实例：
  // 对象在册、allowlist 漏登，完整门禁 65/65 绿而该对象缺席。
  const unlisted = CHECKS.map((check) => check.name).filter((name) => !SAGE_CHECK_NAMES.includes(name))
  if (unlisted.length > 0) {
    throw new Error(`已注册的检查不在 Sage gate allowlist 里（永远不会运行）：${unlisted.join('、')}——登记进 SAGE_CHECK_NAMES 或删除注册`)
  }
  return SAGE_CHECK_NAMES.map((name) => byName.get(name))
}

// 注册表级自检（P-08）：每个注册项必须声明非空 remediation——第 87 条悄悄不写时，
// 摘要会静默少一行「怎么修」。此断言在任何模式启动前执行，违规即响亮退出，
// 不依赖任何测试去跑它（断言函数本身由 gate-result-selftest 守着）。
{
  const remediationCheck = assertRemediationDeclared(CHECKS)
  if (!remediationCheck.valid) {
    for (const message of remediationCheck.errors) {
      process.stderr.write(`gate 注册表缺 remediation：${message}\n`)
    }
    process.exit(1)
  }
}

/**
 * 跑一个 `node:test` 测试文件，把失败用例名抽成门禁的违规明细。
 *
 * 为什么不用 `process.execPath`：在 pnpm 生命周期脚本下它是**宿主 Electron 可执行文件**，
 * Electron 不认为自己在当 node 而是再开一个 app 实例，单实例锁之下立刻以 0 退出——
 * 父进程看到的是「退出码 0、stdout 空」，而 `runScript` 只读退出码，
 * 于是**测试一条都没跑也会判绿**（ADR-0040 / `scripts/lib/real-node.mjs`）。
 * 这正是总账 P-02「仪器假绿」的形状，所以这里必须走 `nodeCommand()`。
 * @param {string} relPath 测试文件的仓库根相对路径
 * @param {string} failureLabel 没有任何可解析失败行时的兜底说明
 * @param {number} [timeoutMs] 超时上限；默认 120s。**并发/见证类用例必须显式抬高**：
 *   QG-006B 的聚合并发一轮就是两次完整 gate，按住默认值会得到「超时判红」而不是
 *   「并发不安全」——那正是 P-21 的形态（环境读数与代码缺陷报成同一句话）。
 *   抬高预算不等于放弃信号：真超时由 `describeTestRunFailure` 单独判词，
 *   与「用例判红」在输出上长得不一样。
 * @returns {{passed: boolean, violations: string[]}}
 */
function runNodeTestFile(relPath, failureLabel, timeoutMs = 120000) {
  const { command, env } = nodeCommand()
  const script = join(repoRoot, relPath)
  if (useAsyncSubprocess) {
    return runNodeArgsAsync(repoRoot, command, ['--test', script], timeoutMs, env).then((result) => (
      result.code === 0
        ? { passed: true, violations: [] }
        : { passed: false, violations: describeTestRunFailure({ result, scriptPath: relPath, failureLabel }) }
    ))
  }
  const result = runScript(repoRoot, `"${command}" --test "${script}"`, timeoutMs, env)
  if (result.code === 0) return { passed: true, violations: [] }
  return { passed: false, violations: describeTestRunFailure({ result, scriptPath: relPath, failureLabel }) }
}

/** Run one node:test process over a related contract suite. */
function runNodeTestFiles(relPaths, failureLabel, timeoutMs = 120000) {
  const { command, env } = nodeCommand()
  const absPaths = relPaths.map((relPath) => join(repoRoot, relPath))
  if (useAsyncSubprocess) {
    return runNodeArgsAsync(repoRoot, command, ['--test', ...absPaths], timeoutMs, env).then((result) => (
      result.code === 0
        ? { passed: true, violations: [] }
        : {
          passed: false,
          violations: describeTestRunFailure({
            result,
            scriptPath: relPaths.join(' '),
            failureLabel,
          }),
        }
    ))
  }
  const scripts = absPaths.map((abs) => `"${abs}"`).join(' ')
  const result = runScript(repoRoot, `"${command}" --test ${scripts}`, timeoutMs, env)
  if (result.code === 0) return { passed: true, violations: [] }
  return {
    passed: false,
    violations: describeTestRunFailure({
      result,
      scriptPath: relPaths.join(' '),
      failureLabel,
    }),
  }
}

function commandFailure(label, result) {
  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
  const output = process.env.CI
    ? combined.slice(-16_000)
    : combined.split('\n').slice(-8).join(' / ')
  const code = result.code === null ? '未给出退出码' : `退出码 ${result.code}`
  const note = result.note === undefined ? '' : `；${result.note}`
  return `${label} 失败（${code}${note}）${output === '' ? '' : `：${output}`}`
}

/**
 * Sage 默认门禁只跑自有壳的可构建性，不遍历 legacy packages。
 *
 * The test step is TWO segments with their own budgets (2026-10-23). Measured: the whole suite
 * took 227 s against a 300 s budget, and eleven of its specs each spawn a real Electron/Host/app
 * process for 30–180 s. One slow launch under load pushed the single step over budget and it then
 * reported all 2829 tests as failed — a granularity defect, not a code defect: a window probe
 * timing out says nothing about the 2782 unit tests beside it.
 *
 * Segment budgets are sized from measurement, not guessed: light 22 s (budget 180 s, 8x), electron
 * 277 s serialised (budget 600 s, 2x). A timeout in either still fails the gate; it just fails the
 * segment that actually ran out, under its own name.
 */
function runSageShellQuality() {
  const shellRoot = join(repoRoot, 'apps', 'sage-shell')
  const violations = []
  // `pnpm run build` runs full strict `tsc` (identical typecheck + emit) then `build-renderer.mjs`,
  // avoiding a redundant second full TypeScript pass while preserving identical type-error enforcement.
  const buildResult = runScript(shellRoot, 'pnpm run build', 300000)
  if (buildResult.code !== 0) violations.push(commandFailure('apps/sage-shell typecheck+build', buildResult))
  // Budgets are measured, not guessed: at load ~4 the electron segment takes 276 s and the unit
  // segment ~60 s (2026-11-18). A 600 s cap leaves 2.2x headroom, which a loaded machine consumes —
  // the step is then killed and reported as a failure that names no assertion. The caps below keep
  // a genuine hang bounded while covering a 3-4x slowdown.
  for (const [step, budget] of [['test', process.env.CI ? 1_200_000 : 300_000], ['test:electron', 1200000]]) {
    const result = runScript(shellRoot, `pnpm run ${step}`, budget)
    if (result.code !== 0) violations.push(commandFailure(`apps/sage-shell ${step}`, result))
  }
  return {
    passed: violations.length === 0,
    violations,
    note: '已依次执行 Sage Shell build（含 strict tsc typecheck）→ test → test:electron；未遍历 legacy packages',
  }
}

/** Sage packaging quick gate only executes manifest-declared pure contract tests. */
function runSagePackagingContractTests() {
  const manifest = checkSagePackagingContractManifest(repoRoot)
  if (manifest.status !== 'pass') {
    return {
      status: 'fail',
      expected: SAGE_PACKAGING_PURE_TEST_COUNT,
      discovered: SAGE_PACKAGING_PURE_TEST_COUNT,
      checked: 0,
      skipped: 0,
      failed: SAGE_PACKAGING_PURE_TEST_COUNT,
      typedSkips: [],
      reason: 'Sage packaging 测试分母无效，pure 合同未执行',
      violations: manifest.violations,
      note: manifest.note,
    }
  }
  const { command, env } = nodeCommand()
  const toResult = (result) => {
    const passed = result.code === 0
    return {
      status: passed ? 'pass' : 'fail',
      expected: SAGE_PACKAGING_PURE_TEST_COUNT,
      discovered: SAGE_PACKAGING_PURE_TEST_COUNT,
      checked: passed ? SAGE_PACKAGING_PURE_TEST_COUNT : 0,
      skipped: 0,
      failed: passed ? 0 : SAGE_PACKAGING_PURE_TEST_COUNT,
      typedSkips: [],
      reason: passed
        ? `Sage packaging pure 合同 ${SAGE_PACKAGING_PURE_TEST_COUNT}/${SAGE_PACKAGING_PURE_TEST_COUNT} 通过`
        : 'Sage packaging pure 合同失败',
      violations: passed ? [] : [commandFailure('Sage packaging pure 合同', result)],
      note: '只执行 pure 层；platform/input/live 均未进入 quick gate，且不读取 packaging-sage/staging/input',
    }
  }
  if (useAsyncSubprocess) {
    return runNodeArgsAsync(repoRoot, command, [join(repoRoot, 'packaging-sage/tests/run-contract-tests.mjs')], 120000, env)
      .then(toResult)
  }
  const result = runScript(
    repoRoot,
    `"${command}" packaging-sage/tests/run-contract-tests.mjs`,
    120000,
    env,
  )
  return toResult(result)
}

/** BASE-05 路径行为自测。 */
function runSageBasePathSelftests() {
  return runNodeTestFiles([
    'scripts/gates/sage-base-path-hygiene.test.mjs',
  ], 'Sage BASE 动态仓根路径卫生自测失败', 120000)
}

/** 只跑探针射程自测；不检查探针的读写副作用，也不检查硬编码机器路径。 */
function runTestProbeScopeSelftest() {
  return runNodeTestFiles(
    ['scripts/gates/test-probe-scope.test.mjs'],
    '临时探针射程自测失败',
    120000,
  )
}

function runSageAssetsCheck() {
  const { command, env } = nodeCommand()
  const script = join(repoRoot, 'scripts', 'generate-sage-assets.mjs')
  const toResult = (result) => ({
    passed: result.code === 0,
    violations: result.code === 0 ? [] : [commandFailure('Sage 候选资产一致性检查', result)],
    note: '只检查已生成资产与 manifest；资产 releaseGate 仍由 manifest 的 blocked 状态决定',
  })
  if (useAsyncSubprocess) {
    return runNodeArgsAsync(repoRoot, command, [script, '--check'], 120000, env).then(toResult)
  }
  return toResult(runScript(repoRoot, `"${command}" "${script}" --check`, 120000, env))
}

/**
 * 收集 `docs-link-integrity` 要校验的文档：`docs/` 全部 Markdown + 仓库根的两份。
 *
 * 范围是刻意的：包内文档（各包的 `docs/`、`packaging/` 下的 Markdown）是另一个面，
 * 未纳入本项。边界写在 `scripts/gates/docs-links.mjs` 的模块注释里。
 * @returns {Array<{path: string, text: string}>}
 */
/**
 * 收集安装后归一化的扫描射程（仓库根相对路径）。
 *
 * 只收源码后缀、跳过 node_modules 与 .git：判据是「这些符号在源码里只有一个 function 定义」，
 * 编译产物（apps/sage-shell/lib）是同一份源码的派生物，把它们计入会让每个符号恒有多处定义。
 */
function collectProfileNormalizationSources() {
  const out = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!/\.(?:ts|tsx|mjs|js)$/u.test(entry.name)) continue
      // Test files legitimately contain source-shaped fixture strings; counting them as a second
      // implementation would red the gate on its own fixtures and teach people to ignore it.
      if (/\.test\.(?:ts|tsx|mjs|js)$/u.test(entry.name)) continue
      out.push(relative(repoRoot, full).split(sep).join('/'))
    }
  }
  for (const root of NORMALIZATION_SCAN_ROOTS) walk(join(repoRoot, root))
  return out.sort()
}

function collectDocFiles() {
  const out = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.md')) out.push({ path: relative(repoRoot, full), text: readFileSync(full, 'utf8') })
    }
  }
  walk(join(repoRoot, 'docs'))
  for (const rel of ['AGENTS.md', 'README.md']) {
    if (existsSync(join(repoRoot, rel))) out.push({ path: rel, text: readFileSync(join(repoRoot, rel), 'utf8') })
  }
  return out
}

/** 列出 docs/adr 下的 ADR 文件（仓库根相对路径）。 */
function listAdrFiles() {
  const dir = join(repoRoot, 'docs', 'adr')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => /^ADR-\d{4}\.md$/.test(name))
    .sort()
    .map((name) => `docs/adr/${name}`)
}

/** 读取子模块实际 HEAD；未初始化或不可读时返回 undefined。 */
function submoduleHead() {
  const path = join(repoRoot, 'vendor', 'dsh-desktop', 'deepseek-harness')
  try {
    return execFileSync('git', ['-C', path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

function readIfExists(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

/**
 * 判定器读仓库相对路径文本；读不到返回 null（区别于空文件）。
 *
 * 判定器保持纯函数、读取器由装配处注入，是 QG-006A 的隔离契约：测试可以喂内存树，
 * 不必先造一棵真树。这里的 `null` 必须是「读不到」而不是「读到了空内容」——
 * 入口文件缺失与入口文件为空是两件事，前者要判红。
 */
function readRepoText(relPath) {
  try {
    const target = join(repoRoot, relPath)
    return existsSync(target) ? readFileSync(target, 'utf8') : null
  } catch {
    return null
  }
}

function parseArgs(argv) {
  let mode = 'quick'
  let scope = 'sage'
  let list = false
  let json = false
  let requireNoSkip = false
  let attest = null
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--list') list = true
    else if (argv[i] === '--json') json = true
    else if (argv[i] === '--require-no-skip') requireNoSkip = true
    else if (argv[i] === '--attest') {
      // `--attest` 可带值（被见证的命令，默认 node scripts/gate.mjs）；
      // 不带值时也要能识别，所以先看下一个参数是不是另一个开关。
      if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
        attest = argv[i + 1]
        i += 1
      } else {
        attest = `${join(repoRoot, 'scripts', 'gate.mjs')}`
      }
    } else if (argv[i] === '--scope') {
      if (argv[i + 1] === undefined) return { error: '--scope 缺少值（sage）' }
      scope = argv[i + 1]
      i += 1
    } else if (argv[i] === '--mode') {
      if (argv[i + 1] === undefined) return { error: '--mode 缺少值（quick / full）' }
      mode = argv[i + 1]
      i += 1
    } else {
      return { error: `未知参数：${argv[i]}` }
    }
  }
  if (!SCOPES.includes(scope)) return { error: `未知 scope：${scope}（可用：${SCOPES.join(' / ')}）` }
  if (!MODES.includes(mode)) return { error: `未知模式：${mode}（可用：${MODES.join(' / ')}）` }
  return { mode, scope, list, json, requireNoSkip, attest }
}

/**
 * `--attest`：见证一次门禁运行，证明它没有改动被见证的仓库（QG-006B）。
 *
 * 为什么这个入口必须由门禁自己提供、而不是只存在于测试里：CI（QG-007）要在
 * **独立 runner** 上用同一份快照契约复算同一件事，而测试文件在 runner 上不是
 * 一个可调用的契约面。快照格式、声明根集合与差异类型都来自
 * `scripts/lib/repo-snapshot.mjs`，此处只负责「跑一次、比两次、说人话」。
 *
 * 证据写在见证者自己的临时根里，**不写回被见证的仓库**——否则见证本身就成了
 * 它要测的那种副作用。
 * @param {string} target 被见证的可执行文件
 * @param {string} mode quick/full，作为 `--mode` 传给被见证的命令
 * @param {boolean} json
 * @param {string} scope
 * @param {boolean} requireNoSkip
 * @returns {Promise<number>} 退出码
 */
async function runAttestation(target, mode, json, scope, requireNoSkip) {
  const { attestCommand } = await import('./lib/repo-attest.mjs')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')

  const witnessRoot = mkdtempSync(join(tmpdir(), 'gate-attest-'))
  const verdict = await attestCommand({
    repoRoot,
    command: process.execPath,
    args: [target, '--scope', scope, '--mode', mode, '--json', ...(requireNoSkip ? ['--require-no-skip'] : [])],
    tmpRoot: witnessRoot,
    timeoutMs: 30 * 60 * 1000,
  })
  const report = {
    schemaVersion: 1,
    kind: 'gate-attestation',
    scope,
    mode,
    target,
    witnessRoot,
    authority: 'L2-local',
    outcome: verdict.outcome,
    exitCode: verdict.exitCode,
    exitSignal: verdict.exitSignal,
    identical: verdict.identical,
    unexplained: verdict.unexplained,
    concurrentActivity: verdict.concurrentActivity,
    beforeDigest: verdict.beforeDigest,
    afterDigest: verdict.afterDigest,
    diffCount: verdict.diffCount,
    diffs: verdict.diffs,
    plan: verdict.plan,
  }
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    process.stdout.write(
      `${verdict.identical ? 'ok' : 'fail'} 见证 ${target}（mode=${mode}）：`
      + `before=${verdict.beforeDigest.slice(0, 16)} after=${verdict.afterDigest.slice(0, 16)} `
      + `identical=${verdict.identical} 差异=${verdict.diffCount}\n`,
    )
    for (const diff of verdict.diffs) {
      process.stdout.write(`     - ${diff.kind} ${diff.path}\n`)
    }
    process.stdout.write(`     见证者临时根（证据，不入库）：${witnessRoot}\n`)
  }

  // 通过时把见证者根收掉，判红时**留着**。
  //
  // 这条不是顺手加的：本卡在自己的结论里刚数过「2,066 个残留根来自从不清理的临时目录」，
  // 而 `--attest` 每次成功都会建一个空根——不清理就是同一个缺陷换了个地方复发。
  // 反向的那一半同样重要：判红时留下的证据是「为什么红」的唯一现场，删掉它等于
  // 把失败变成一句无法复查的话。
  if (verdict.identical) {
    try {
      rmSync(witnessRoot, { recursive: true, force: true })
    } catch { /* 删不掉不影响判定；临时目录不是判据面 */ }
  }
  report.witnessRootRetained = !verdict.identical
  return verdict.identical ? 0 : 1
}

/** 程序入口：解析参数、跑校验、按失败数设置退出码。 */
async function main() {
  const { mode, scope, list, json, requireNoSkip, attest, error } = parseArgs(process.argv.slice(2))
  if (error) {
    process.stderr.write(`${error}\n`)
    process.exitCode = 2
    return
  }
  let scopedChecks
  try {
    scopedChecks = checksForScope(scope)
  } catch (failure) {
    process.stderr.write(`${failure instanceof Error ? failure.message : String(failure)}\n`)
    process.exitCode = 2
    return
  }
  if (attest !== null) {
    // 异步入口：见证要等子进程真的结束（含信号路径），不能靠顶层 await 之外的
    // 同步流程。退出码由 runAttestation 决定，与门禁自身的失败数分开。
    runAttestation(attest, mode, json, scope, requireNoSkip).then((code) => {
      process.exitCode = code
    }, (failure) => {
      process.stderr.write(`见证失败：${failure?.message ?? String(failure)}\n`)
      process.exitCode = 2
    })
    return
  }
  if (list) {
    const checks = scopedChecks.map((check) => ({
      name: check.name, modes: check.modes ?? MODES,
      ...(check.strictOnly ? { strictOnly: true } : {}),
    }))
    process.stdout.write(json
      ? `${JSON.stringify({ schemaVersion: 1, kind: 'gate-list', scope, checks }, null, 2)}\n`
      : `${checks.map((check) => check.name).join('\n')}\n`)
    return
  }

  // A timeout or SIGKILL skips the `finally` in runtime-artifact-attestation.ts.
  // Sweep only roots older than any live run, before the checks start.
  const staleAttestationRoots = cleanupStaleAttestationDirs()
  if (staleAttestationRoots.removed.length > 0 || staleAttestationRoots.failed.length > 0) {
    process.stderr.write(
      `gate: attestation temp janitor removed ${staleAttestationRoots.removed.length} stale root(s)`
      + `${staleAttestationRoots.failed.length > 0 ? `, ${staleAttestationRoots.failed.length} failed` : ''}\n`,
    )
  }

  // 分母的两半由**同一个谓词**推出：跑哪些（`isCheckActive`）与哪些没跑
  // （`computeNotCovered` = 它的补集）。两者一旦各写各的，就会出现「既没跑、
  // 也没报未覆盖」的项，而守恒（跑到的 + 未覆盖的 = 注册表全量）正是这条读数
  // 唯一的判据（ADR-0102）。
  const active = scopedChecks.filter((check) => isCheckActive(check, mode, { requireNoSkip }))
  // 未被本模式覆盖的校验项（`scripts-runnable` 等 7 条是 full-only）。它们不进入分母，
  // 因此必须**在读数里被说出来**：否则「75/76 项通过」会被读成「门禁看过了 76 项，
  // 其余不存在」，而实际是这个模式根本没碰过它们。2026-09-16 的 typecheck 回归
  // （10 处 TS2339 + 6 处测试类型错）正是这样对提交前门禁隐形的——只跑了 quick 就
  // 声称通过，是 P-04 的变体。
  const notCovered = computeNotCovered(scopedChecks, mode, { requireNoSkip })
  const concurrency = Math.max(1, Math.min(12, availableParallelism()))
  let report
  useAsyncSubprocess = true
  try {
    report = await runGateChecks(active, { requireNoSkip, notCovered, concurrency })
  } finally {
    useAsyncSubprocess = false
  }
  if (json) {
    process.stdout.write(`${JSON.stringify({
      schemaVersion: 1,
      kind: 'gate-report',
      scope,
      mode,
      requireNoSkip,
      summary: report.summary,
      results: report.results,
    }, null, 2)}\n`)
  } else {
    process.stdout.write(`gate scope=${scope} mode=${mode}\n`)
    for (const result of report.results) {
      const label = result.status === 'pass' ? 'ok  ' : result.status === 'skip' ? 'skip' : 'fail'
      const accounting = `expected=${result.expected}, discovered=${result.discovered}, checked=${result.checked}, skipped=${result.skipped}, failed=${result.failed}`
      process.stdout.write(`${label} contract ${result.name} [${accounting}]（${result.note ?? result.reason}）\n`)
      if (result.status === 'fail') {
        for (const violation of result.violations) process.stdout.write(`     - ${violation}\n`)
        if (result.remediation) process.stdout.write(`     → ${result.remediation}\n`)
      }
    }

    // 汇总行（含「未核对 N 项（不是通过）」的独立句）由 `gate-result.mjs` 渲染：
    // CLI 摘要不会由注册回调自测覆盖，P-17 的
    // 修复必须由 `gate-result-selftest` 守着，否则下一次被顺手删掉时不会有红灯。
    // 分母的另一半（本模式没跑到的项）用 `MODES` 的反集算，而不是写死「full」——
    // 射程随模式集合变化，写死会在加第三个模式时静默说谎（P-06）。
    const otherModes = [
      ...MODES.filter((candidate) => candidate !== mode),
      ...(!requireNoSkip && scopedChecks.some((check) => check.strictOnly) ? ['strict'] : []),
    ].join('/')
    for (const line of renderGateSummary(report.summary, { mode, otherModes })) {
      process.stdout.write(`${line}\n`)
    }
  }
  process.exitCode = report.exitCode
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((failure) => {
  // An awaited check can reject outside the per-check try/catch (e.g. the runner itself throws).
  // Exit non-zero: a gate that could not run must never read as a pass (P-01).
  process.stderr.write(`门禁运行失败：${failure?.message ?? String(failure)}\n`)
  process.exitCode = 2
})
