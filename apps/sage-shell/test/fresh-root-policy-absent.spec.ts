import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { ServiceProviders } from '../src/appservice/contracts.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { selectActiveMatter } from '../src/main/matter/active-matter-selection.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { loadSessionPromptRequirementBundle } from '../src/main/runtime/publication-bundle.js'
import { createProjectionReadPolicy } from '../src/main/authority/projection-read-policy.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { createSessionSendReconcile } from '../src/main/session/session-send-reconcile.js'
import { createMatterLinkStore } from '../src/main/matter/matter-workspace-links.js'
import { createSessionTurnClose } from '../src/main/session/session-turn-close.js'
import { createTokenVault, type VaultSession } from '../src/main/authority/token-vault.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

/**
 * P0-5-T2: fresh-root 缺 policy 零写 focused 断言。
 *
 * 票据（docs/plans/2026-10-15-sage-p0-closure-execution-plan.md:142）要求四入口
 * （context/select、matter/link、draft.create、session/send）在「首启落 pristine 之后、
 * organization-policy.json 尚未写入」的 fresh root 上给出具名拒绝，并且数据根磁盘零新增文件。
 *
 * 本 spec 只断言票据字面要求，不做任何弱化：具名 code = `policy-provider-unavailable`，
 * 零写 = 调用前后数据根递归快照的差集为空。
 *
 * 状态（2026-10-16）：**已转绿并进默认 suite**。T2a（契约层具名 code 传播）与 T2b
 * （send 在 policy 准入前零写）均已落地，`SAGE_POLICY_ABSENT_SPEC` env-gate 已撤除。
 *
 * 本票不是「补测试就能闭合」的：2026-10-15 的实测取证把 P0-5-T2 从「写测试的离线票」重定为
 * **production 票**（见 docs/notes/implemented/security/2026-10-15-p0-5-t2-requirement-reclassification.md
 * 与 ADR-0353）：当时四入口无一返回 `policy-provider-unavailable`，且 `draft.create` 的公开
 * `DraftStatus` 契约根本没有 code 字段。
 *
 * 2026-10-15 的 Red 读数（4 failed / 4，exit 1）冻结在：
 *   tmp/outputs/p0-5-t2-20261015/red-run-current-20261015.log
 *
 * 仪器前提（两条，都会让零写断言假绿 —— P-02 形态）：
 *   1. 数据根必须是 canonical realpath（macOS 的 tmpdir 是 /var → /private/var symlink，
 *      store 要求 realpath === 自身，否则 store 打不开、错误被吞成 undefined）。
 *   2. 目录必须以 mode 0700 建立（走 production 的 `ensureSageDirectoriesSync`；裸
 *      `mkdir(recursive)` 得到 0755，store 同样打不开）。
 * 二者由 `freshRootWithoutPolicy` 满足，并由末尾的阳性对照持续看守。
 */

const requirementIt = it

const NOW = '2026-10-02T12:00:00.000Z'
const CALLER = { correlation: 'caller:fresh-root-policy-absent' }

const SESSION: VaultSession = {
  accessToken: 'fixture-access-token',
  idToken: 'fixture-id-token',
  displayName: 'Fixture Operator',
  identityHandle: 'handle:fixture-operator',
  issuer: 'https://issuer.fixture.test/oidc',
  authenticatedAt: '2026-10-02T11:00:00.000Z',
  expiresAt: '2026-10-02T13:00:00.000Z',
}

/** 票据点名的具名 code。取证确认它当前只存在于 kernel（security/identity-policy.ts:641）。 */
const NAMED_POLICY_CODE = 'policy-provider-unavailable'

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

/** 数据根递归快照：相对路径排序列表。空数组 = 磁盘零新增文件。 */
function snapshotEntries(root: string): string[] {
  const walk = (dir: string, prefix: string): string[] => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return []
    }
    const out: string[] = []
    for (const name of names) {
      const relative = prefix === '' ? name : `${prefix}/${name}`
      out.push(relative)
      // symlink 与文件都不再展开；只有真实目录会 yield 子项。
      try {
        out.push(...walk(join(dir, name), relative))
      } catch {
        // 非目录（或不可读）到此为止。
      }
    }
    return out.sort()
  }
  return walk(root, '')
}

/**
 * fresh root：home 与 Sage root 都建好，但不写 organization-policy.json。
 * 除 $SAGE_ROOT 目录本身外，磁盘上没有任何预置文件。
 */
/** `activateContext`: the protected entries refuse at different steps. `context/select` must see
 *  an INACTIVE context (its CAS baseline is generation 0); the other three must see an ACTIVE one,
 *  or they stop at the context step which is upstream of the policy question. */
async function freshRootWithoutPolicy({ activateContext = true }: { readonly activateContext?: boolean } = {}): Promise<{
  readonly home: string
  readonly paths: ReturnType<typeof resolveSagePaths>
  readonly vault: ReturnType<typeof createTokenVault>
  readonly providers: ServiceProviders
  readonly activeMatterContext: ReturnType<typeof createActiveMatterContext>
}> {
  // canonical root 是必需条件：attempt store 的 storage root 要求 realpath === 自身，
  // macOS 的 tmpdir 是 /var → /private/var 的 symlink，用原始 mkdtemp 路径会让 store
  // 整个打不开（错误被 store 吞成 undefined），于是"零写"断言恒绿 —— P-02 仪器假绿。
  const home = realpathSync(await mkdtemp(join(tmpdir(), 'sage-fresh-root-policy-absent-')))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const paths = resolveSagePaths({ home, platform: 'darwin', root: join(home, 'Sage') })
  // 首启落 pristine：走 production 的同一原语（paths.ts:260 ensureSageDirectoriesSync），
  // 它以 mode 0700 建立 Sage-owned 目录树 —— attempt store 的 storage root 要求 0700，
  // 用裸 mkdir(recursive) 会得到 0755，store 打不开，探针测的就不是 policy 门。
  ensureSageDirectoriesSync(paths)
  // organization-policy.json 刻意不写。

  const vault = createTokenVault({ mintSessionRef: () => 'session:fresh-root' })
  const flow = vault.beginPending()
  expect(flow).not.toBeNull()
  expect(vault.signIn(flow!, SESSION)).toBe(true)

  const attemptStore = createSessionPromptAttemptStore({ sagePaths: paths })
  cleanups.push(async () => { attemptStore.close() })

  const turnClose = createSessionTurnClose({
    attempts: attemptStore,
    now: () => NOW,
  })
  const reconcile = createSessionSendReconcile({
    attempts: attemptStore,
    readChannel: async () => ({ state: 'no-session' as const, execution: 'idle' as const, lastTurnEnd: null, lastTurnEndEdge: null }),
    close: turnClose,
  })

  const activeMatterContext = createActiveMatterContext()
  // P0-5-T2b: activate the context so the send path can reach the identity/policy step. Without
  // it every protected entry refuses at the *context* step, which is upstream of the question
  // this spec asks (does a missing policy file surface its own named code?). Activation here is a
  // test fixture, not a product path: in production the context cannot be active without a policy,
  // because selection itself needs the matter.read grant — see ADR-0353's layer-attribution note.
  if (activateContext) {
    activeMatterContext.activate({
      expectedContextGeneration: 0,
      next: {
        actorScopeRef: 'actor:fresh-root',
        matterId: 'matter:fresh-root',
        revisionId: 'revision:fresh-root.1',
        workspaceRef: 'workspace:fresh-root',
        trustedWorkspaceRoot: '/trusted/workspace',
        sessionRef: 'session:fresh-root',
        frameGeneration: 7,
      },
    })
  }
  // P0-5-T2a: a real link store over a temp dir, so the admission's own reads are exercised.
  const linkStore = createMatterLinkStore({
    linksDir: join(home, 'links'), now: () => NOW, nextId: () => '1',
  })
  // 与 main/index.ts 同一读策略实现；缺 policy 时 evaluateGrant 返回 undefined（unanswerable）。
  const readPolicy = createProjectionReadPolicy({
    vault,
    policyPath: paths.organizationPolicyFile,
    readFileBytes: (path) => readFileSync(path),
    now: () => NOW,
  })
  const authority = {
    policyPath: paths.organizationPolicyFile,
    readFileBytes: (path: string) => readFileSync(path),
    now: () => NOW,
  }

  const providers = createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'probe', retryable: true },
    vault,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'fixture-only' as const }) },
    callerBinding: CALLER,
    activeMatterContext,
    framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
    authority,
    sessionPromptAttempts: attemptStore,
    // P0-5-T2b: the context step reads the current revision before the identity/policy step runs.
    // Without this port every protected entry stops at `context` and the policy question is never
    // asked. (Reachable in production when a provisioned policy is later removed while a matter
    // stays selected — the context survives, the grant no longer resolves.)
    matterRehydrate: () => ({ matter: {} as never, current: true }),
    sessionSendReconcile: reconcile,
    requirementBundle: loadSessionPromptRequirementBundle(),
    // 与 main/index.ts:1164 同一装配：真实 selectActiveMatter + T03 read policy。
    selectActiveMatter: async (candidate) => {
      const result = await selectActiveMatter({
        candidate,
        context: activeMatterContext,
        ports: {
          readActiveIdentitySession: () => {
            const session = vault.identitySession()
            return session === null ? undefined : { sessionRef: session.sessionRef }
          },
          authorizeMatterRead: (request) => readPolicy.authorizeMatterRead(request),
          resolveCurrentRevision: () => undefined,
          resolveDefaultWorkspace: () => undefined,
          readFreshWorkspaceFold: () => undefined,
          snapshotFramePolicy: () => ({ generation: 7, ready: true, contaminated: false }),
        },
      })
      if (result.ok) {
        return { state: 'selected' as const, context: { state: 'active' as const, ...result.projection } }
      }
      if (result.code === 'stale-context-generation') {
        return { state: 'refused' as const, code: 'active-context-stale' as const, retryable: true }
      }
      if (result.code === 'read-access-denied') {
        return { state: 'refused' as const, code: 'active-context-denied' as const, retryable: false }
      }
      // P0-5-T2a: mirror main/index.ts — the read policy's own named cause survives to the route.
      if (result.code === 'policy-provider-unavailable') {
        return { state: 'refused' as const, code: 'policy-provider-unavailable' as const, retryable: true }
      }
      return { state: 'refused' as const, code: 'active-context-unavailable' as const, retryable: true }
    },
    // P0-5-T2a: wire the real matter-link admission (main/index.ts:928 does the same). Without
    // it the route answers its own `matter-link-unavailable` fallback and the policy path is
    // never exercised — the exact shape this spec exists to catch.
    // P0-5-T2b: the context step verifies the active matter's default workspace link before the
    // identity/policy step runs. This is the *projection* read (main/index.ts wires the real one
    // from the same store); the admission's own `readLinks` below stays the real empty store, so
    // the matter/link case still exercises the genuine write path.
    matterLinks: () => ({
      state: 'read' as const,
      links: [{
        matterRef: 'matter:fresh-root',
        workspaceRef: 'workspace:fresh-root',
        workspacePath: '/trusted/workspace',
        linkedAt: NOW,
        isDefault: true,
      }],
      trail: [],
    }),
    workspaceList: async () => ({
      source: 'workspace-follow' as const,
      state: 'read' as const,
      reason: null,
      entries: [{
        workspaceId: 'workspace:fresh-root',
        path: '/trusted/workspace',
        title: 'Fresh Root Workspace',
        sessionCount: 0,
        createdAt: NOW,
        updatedAt: NOW,
      }],
      order: ['workspace:fresh-root'],
      archivedSessions: 0,
      frames: 1,
      unapplied: 0,
    }),
    matterLinkAdmission: {
      authorizeMatterRead: ({ sessionRef, matterRef }) => {
        const result = readPolicy.checkMatterRead({ sessionRef, matterId: matterRef })
        if (result === undefined) return undefined
        if (result.state === 'unavailable') {
          return result.code === undefined
            ? { state: 'unavailable' as const }
            : { state: 'unavailable' as const, code: result.code }
        }
        return { state: result.state }
      },
      resolveCurrentMatter: () => undefined,
      readWorkspaces: async () => ({
        source: 'workspace-follow' as const,
        state: 'unavailable' as const,
        reason: 'not-read' as const,
        entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0,
      }),
      readLinks: () => linkStore.snapshot(),
      write: () => ({ state: 'unavailable' as const, links: [], trail: [] }),
    },
  })

  // The pre-admission repair step itself, exposed so the positive control below can prove the
  // zero-write instrument still sees a write (see "instrument control" describe).
  return { home, paths, vault, providers, activeMatterContext, reconcile }
}

async function post(
  providers: ServiceProviders,
  path: string,
  body: unknown,
): Promise<{ readonly status: number; readonly body: Record<string, unknown> }> {
  const response = await handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { callerBinding: CALLER, providers } as never,
  )
  return { status: response.status, body: await response.json() as Record<string, unknown> }
}

/** 票据「具名拒绝」的字面判据：从返回包中取出 route 层公开的 code 字段。 */
function publicCode(body: Record<string, unknown>): unknown {
  return body.code ?? null
}

/**
 * 零写判据 = 调用前后差集为空。
 *
 * 不能写成 `snapshotEntries(root).toEqual([])`：setup 已走 production 的
 * `ensureSageDirectoriesSync`（paths.ts:260，经 ownedDirectories 建 11 个目录，
 * 含 root 下的 drafts / electron / harness），基线本就不是空的。用绝对空判定
 * 会构造性失败（F-16）。
 */
function gainedEntries(root: string, before: readonly string[]): string[] {
  const seen = new Set(before)
  return snapshotEntries(root).filter((entry) => !seen.has(entry))
}

describe('P0-5-T2 · fresh root without organization-policy.json', () => {
  requirementIt('context/select refuses with the named policy code and writes nothing to the data root', async () => {
    // Selection IS the entry that would create the context, so it runs against an inactive one.
    const h = await freshRootWithoutPolicy({ activateContext: false })
    // 零写基线：`ensureSageDirectoriesSync` 已建好 Sage-owned 目录树（drafts/electron/harness…），
    // 所以基线**不是**空数组。判据是「调用前后差集为空」（gainedEntries），
    // 不是「root 内绝对为空」——后者与 setup 直接矛盾，构造性不可能通过。
    const before = snapshotEntries(h.paths.root)

    const result = await post(h.providers, '/.sage/context/select', {
      matterId: 'matter:fresh-root',
      expectedContextGeneration: 0,
    })

    expect(gainedEntries(h.paths.root, before)).toEqual([])
    expect(publicCode(result.body)).toBe(NAMED_POLICY_CODE)
  })

  requirementIt('matter/link refuses with the named policy code and writes nothing to the data root', async () => {
    const h = await freshRootWithoutPolicy()
    const before = snapshotEntries(h.paths.root)

    const result = await post(h.providers, '/.sage/matter/link', {
      action: 'link',
      matterRef: 'matter:fresh-root',
      workspaceRef: 'workspace:fresh-root',
    })

    expect(gainedEntries(h.paths.root, before)).toEqual([])
    expect(publicCode(result.body)).toBe(NAMED_POLICY_CODE)
  })

  requirementIt('draft/create refuses with the named policy code and writes nothing to the data root', async () => {
    const h = await freshRootWithoutPolicy()
    const before = snapshotEntries(h.paths.root)

    const result = await post(h.providers, '/.sage/draft/create', { rawInput: '创建一个设备草案' })

    expect(gainedEntries(h.paths.root, before)).toEqual([])
    expect(publicCode(result.body)).toBe(NAMED_POLICY_CODE)
  })

  // 2026-10-16 实机更正：本用例**读作生产声明是不成立的**。它依赖上面的 activateContext
  // 夹具（`activeMatterContext.activate()`）把上下文置为 active。
  //
  // 注意区分两件事（先前版本此处写作「该状态产品不可达」，2026-10-17 更正为过度声称）：
  //   (a) 从**裸 fresh root 从零激活**：生产不可达。激活路径只有 `selectActiveMatter`
  //       （`src` 内 `.activate(` 与 `.replace(` 零命中；唯一的 `ActiveMatterContext.select`
  //       调用点是 active-matter-selection.ts:326），它先要 `matter.read` 授权，而缺 policy
  //       时该读返回 policy-provider-unavailable。
  //   (b) 「上下文已激活 + 随后失去 policy」这个**状态**：生产**可达**。上下文是内存件，
  //       policy 每次请求现读（session-core-identity.ts:79），而 `invalidateActiveMatterContext`
  //       的全部 5 个调用点（index.ts:367/949/961/967/1376）分别由 frame 污染、三处 matter-link
  //       变更与 workspace 删除触发，**没有 policy 失效钩子**。先供给 policy 并选中 matter，
  //       再删除 policy 文件即进入该态 —— spec:193-196 的既有注释已独立记录此路径。
  // 夹具绕过的只是 (a) 的激活步，不是 (b) 的状态本身。
  //
  // 实机读数（dmg-07 安装副本，已登录、无 policy）：
  //   context/select / matter/link / draft/create -> policy-provider-unavailable
  //   session/send                                -> protected-effect-unavailable   <-- 不是具名码
  // 原因是 precheck 的 context 步先于 identity 步失败，而 context 端口不给具名码
  // （app-service.ts:913-916）。具名码只在 identity 步产生（session-core-identity.ts:83）。
  //
  // 「无 active context」这一状态下的正确期望已由 protected-session-effects.spec.ts:372-377
  // 固定为 protected-effect-unavailable。两个 code 是分层准入对**两种状态**的设计答案。
  requirementIt('session/send refuses with the named policy code once the context step is bypassed', async () => {
    const h = await freshRootWithoutPolicy()
    const before = snapshotEntries(h.paths.root)

    const result = await post(h.providers, '/.sage/session/send', {
      matterRef: 'matter:fresh-root',
      workspaceRoot: '/trusted/workspace',
      text: '一条在缺 policy 的 fresh root 上发送的消息',
    })

    // T2b（ADR-0353 D1）：这一条预期先红在零写半边 —— send 在 policy 准入前就建了
    // `data/business-matter/business-matter-v1.sqlite3`（composition.ts:872-884 →
    // session-prompt-prepare.ts:95 → business-matter-event-store.ts:1310）。
    // 断言顺序把零写放前面，使两半各自可观测，不被 code 断言的先红掩盖。
    expect(gainedEntries(h.paths.root, before)).toEqual([])
    // 只在 `activateContext` 夹具（spec:154）预先置活上下文时成立。裸 fresh root 上活动上下文
    // 产品不可达，send 实际落在 precheck 的 context 步，读数为 `protected-effect-unavailable`。
    expect(publicCode(result.body)).toBe(NAMED_POLICY_CODE)
  })

  // 生产可达态的正反对照（sage-71，2026-10-17）：上方 send 用例断言的是「上下文已激活 +
  // 缺 policy」这个状态下的具名码。这不是唯一状态，其反面（上下文未激活）在生产上**可达**
  // ——裸 fresh root 从零激活即落在那里——且应当给通用码。把两态并排断言，文档里
  // 「两个 code 是分层准入对两种状态的设计答案」就不再是叙述，而是仪器每次都要过的判据。
  //
  // 唯一自变量是 `activateContext` 夹具；route、root 构造、已登录 vault、缺 policy 全部相同。
  // 期望值取自 protected-session-effects.spec.ts:372-377 已固定的「无 active context」答案。
  requirementIt('session/send on a bare root (context never activated) refuses with the generic code', async () => {
    const h = await freshRootWithoutPolicy({ activateContext: false })
    const before = snapshotEntries(h.paths.root)

    const result = await post(h.providers, '/.sage/session/send', {
      matterRef: 'matter:fresh-root',
      workspaceRoot: '/trusted/workspace',
      text: '一条在裸 fresh root 上发送的消息',
    })

    // 零写半边与另外三条同判据：context 步先于任何写点。
    expect(gainedEntries(h.paths.root, before)).toEqual([])
    // 上下文步不给具名码（app-service.ts:913-916），故落默认通用码——**不是** NAMED_POLICY_CODE。
    expect(publicCode(result.body)).toBe('protected-effect-unavailable')
  })

  // Positive control (P-02): the four zero-write assertions above are only evidence if this
  // instrument can see a write at all. The pre-admission repair step (`reconcileSessionAttempt`)
  // reads the Sage-owned matter store, and reading it *creates*
  // `data/business-matter/business-matter-v1.sqlite3` on a fresh root. Run that same step against
  // the same kind of root and require the gained-entry list to be non-empty. If this control ever
  // goes green while the four above stay green too, the instrument is vacuous — not the product.
  requirementIt('control: the pre-admission reconcile step does write to a fresh data root', async () => {
    const h = await freshRootWithoutPolicy()
    const before = snapshotEntries(h.paths.root)

    await h.reconcile({ matterRef: 'matter:fresh-root' })

    expect(gainedEntries(h.paths.root, before)).toContain('data/business-matter/business-matter-v1.sqlite3')
  })
})
