/** ADR-0371: the SAGE_TRIAL_MODE seam.
 *
 * These specs pin the parts that decide whether a build may enter trial mode and what the
 * generated policy contains. They deliberately do not launch Electron: the live acceptance
 * (fresh root -> /.sage/state 200 -> activeContext active) is a separate, slower check that
 * needs a materialized root.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import {
  TRIAL_BANNER_TEXT,
  TRIAL_POLICY_DAYS,
  buildTrialPolicy,
  decideTrialRoot,
  prepareTrialRoot,
  provisionTrialPolicy,
  resolveTrialScope,
  decideTrialWorkspace,
  readArtifactTrialBuild,
  readTrialWorkspace,
  trialPolicyTemplatePath,
  trialSessionFacts,
  type TrialPolicyTemplate,
  type TrialRootMarker,
  describeTrialRefusal,
} from '../src/main/authority/trial-mode.js'
import {
  TRIAL_ROOT_MARKER_FILE,
  TRIAL_ROOT_MARKER_SCHEMA,
  readTrialRootMarker,
  writeTrialRootMarker,
} from '../src/profile/trial-root-marker.js'

const created: string[] = []

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'trial-mode-'))
  created.push(root)
  return root
}

/** The three path fields the trial-root helpers read, over one temporary root. */
function trialPaths(root: string): never {
  return {
    root,
    organizationPolicyFile: join(root, 'organization-policy.json'),
    trialOrganizationPolicyFile: join(root, 'trial-organization-policy.json'),
  } as never
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop() as string, { recursive: true, force: true })
})

function template(): TrialPolicyTemplate {
  return {
    schemaVersion: 'sage.organization-policy.v1',
    organizationId: 'org:sage-trial-local',
    policy: { identity: 'urn:sage:trial-mode:local-operator', version: 'trial-mode-v1' },
    membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
    grants: [{
      roleRef: 'role:owner',
      operation: 'session.send',
      actionScope: 'session.prompt',
      effectClass: 'external-write',
      requiresDecision: false,
    }],
  }
}

describe('trial scope is decided by build identity, not by the environment alone', () => {
  it('stays off when SAGE_TRIAL_MODE is unset, whatever the build', () => {
    expect(resolveTrialScope({ isPackaged: false, env: {} })).toEqual({ mode: 'off' })
    expect(resolveTrialScope({ isPackaged: true, env: {} })).toEqual({ mode: 'off' })
    expect(resolveTrialScope({ isPackaged: true, env: { SAGE_TRIAL_BUILD: '1' } })).toEqual({ mode: 'off' })
  })

  it('activates for an unpackaged build', () => {
    expect(resolveTrialScope({ isPackaged: false, env: { SAGE_TRIAL_MODE: '1' } }))
      .toEqual({ mode: 'active', reason: 'unpackaged' })
  })

  it('activates for a package that declares itself a trial build', () => {
    expect(resolveTrialScope({
      isPackaged: true,
      env: { SAGE_TRIAL_MODE: '1', SAGE_TRIAL_BUILD: '1' },
      artifactTrialBuild: true,
    })).toEqual({ mode: 'active', reason: 'trial-build' })
  })

  it('refuses a production artifact even when both environment variables are set', () => {
    // An environment variable is not a property of the binary. Without this check, any shipped
    // .app started with two extra variables would become a trial instance.
    expect(resolveTrialScope({
      isPackaged: true,
      env: { SAGE_TRIAL_MODE: '1', SAGE_TRIAL_BUILD: '1' },
      artifactTrialBuild: false,
    })).toEqual({ mode: 'refused', reason: 'artifact-not-a-trial-build' })
  })

  it('fails closed when the artifact metadata cannot be read at all', () => {
    expect(resolveTrialScope({
      isPackaged: true,
      env: { SAGE_TRIAL_MODE: '1', SAGE_TRIAL_BUILD: '1' },
    })).toEqual({ mode: 'refused', reason: 'artifact-not-a-trial-build' })
  })

  it('refuses a packaged build whose metadata has no trial marker', () => {
    // End to end through the real reader: today the packaging chain writes no
    // `product.trialBuild`, so every shipped artifact lands here. An environment variable must
    // not be able to talk a production package into trial mode.
    const root = temporaryRoot()
    const metadataPath = join(root, 'sage-build.json')
    writeFileSync(metadataPath, JSON.stringify({
      schemaVersion: 4,
      product: {
        name: 'Sage',
        bundleId: 'com.lute.sage',
        version: '0.1.0',
        build: '1',
        architecture: 'arm64',
        distribution: 'internal',
      },
    }))
    expect(readArtifactTrialBuild(metadataPath)).toBe(false)
    expect(resolveTrialScope({
      isPackaged: true,
      env: { SAGE_TRIAL_MODE: '1', SAGE_TRIAL_BUILD: '1' },
      artifactTrialBuild: readArtifactTrialBuild(metadataPath),
    })).toEqual({ mode: 'refused', reason: 'artifact-not-a-trial-build' })
  })

  it('activates from the artifact declaration alone — no environment variable required', () => {
    // The reason this exists: a Finder double-click passes no SAGE_* variables. When activation
    // required SAGE_TRIAL_BUILD as well, the seam was unreachable from a real launch and every
    // protected effect was refused on a fresh install.
    expect(resolveTrialScope({
      isPackaged: true,
      env: {},
      artifactTrialBuild: true,
    })).toEqual({ mode: 'active', reason: 'trial-build' })
  })

  it('refuses, rather than grants, when a trial package is asked for by environment only', () => {
    // The environment may refuse; it may never grant. A production artifact plus the variable is
    // a contradiction, not an instruction.
    expect(resolveTrialScope({
      isPackaged: true,
      env: { SAGE_TRIAL_MODE: '1' },
      artifactTrialBuild: false,
    })).toEqual({ mode: 'refused', reason: 'artifact-not-a-trial-build' })
  })

  it('does not accept a truthy-but-not-1 value', () => {
    expect(resolveTrialScope({ isPackaged: false, env: { SAGE_TRIAL_MODE: 'true' } })).toEqual({ mode: 'off' })
    expect(resolveTrialScope({ isPackaged: false, env: { SAGE_TRIAL_MODE: '0' } })).toEqual({ mode: 'off' })
  })
})

describe('trial session facts are non-secret and time-bounded', () => {
  it('carries the five fields the vault exposes, with a finite window', () => {
    const now = new Date('2026-10-18T00:00:00.000Z')
    const facts = trialSessionFacts(now)
    expect(facts.authenticatedAt).toBe('2026-10-18T00:00:00.000Z')
    expect(Date.parse(facts.expiresAt)).toBeGreaterThan(now.getTime())
    // Finite on purpose: the window check must run in trial mode too (ADR-0371 D2).
    expect(Date.parse(facts.expiresAt)).toBe(now.getTime() + TRIAL_POLICY_DAYS * 24 * 60 * 60 * 1000)
    expect(facts.issuer.length).toBeGreaterThan(0)
    expect(facts.identityHandle.length).toBeGreaterThan(0)
  })
})

describe('the generated policy is a real policy, not a bypass', () => {
  it('shapes the template into a windowed policy that starts now', () => {
    const now = new Date('2026-10-18T00:00:00.000Z')
    const policy = buildTrialPolicy(template(), now)
    expect(policy.validFrom).toBe('2026-10-18T00:00:00.000Z')
    expect(Date.parse(policy.expiresAt)).toBe(now.getTime() + TRIAL_POLICY_DAYS * 24 * 60 * 60 * 1000)
    expect(policy.grants).toHaveLength(1)
    // The window is real: a policy generated now is not active a year later.
    expect(Date.parse(policy.expiresAt)).toBeLessThan(Date.parse('2027-10-18T00:00:00.000Z'))
  })

  it('writes a 0600 policy file into the data root', () => {
    const root = temporaryRoot()
    const paths = { trialOrganizationPolicyFile: join(root, 'trial-organization-policy.json') } as never
    provisionTrialPolicy({ paths, template: template(), now: new Date('2026-10-18T00:00:00.000Z') })
    const written = JSON.parse(readFileSync(join(root, 'trial-organization-policy.json'), 'utf8'))
    expect(written.schemaVersion).toBe('sage.organization-policy.v1')
    expect(written.validFrom).toBe('2026-10-18T00:00:00.000Z')
    expect(statSync(join(root, 'trial-organization-policy.json')).mode & 0o777).toBe(0o600)
  })

  it('refuses to overwrite a policy it did not write', () => {
    // The trial policy file is ours to manage, but a file somebody else authored there must
    // survive untouched: replacing it would leave the run governed by a policy nobody wrote.
    const root = temporaryRoot()
    const policyPath = join(root, 'trial-organization-policy.json')
    const handWritten = {
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'org:real-org',
      policy: { identity: 'urn:sage:issuer-identity:sha256:' + 'a'.repeat(64), version: 'real-v1' },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      grants: [],
    }
    writeFileSync(policyPath, JSON.stringify(handWritten))
    const outcome = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: policyPath } as never,
      template: template(),
      now: new Date('2026-10-18T00:00:00.000Z'),
    })
    expect(outcome).toEqual({ state: 'refused', reason: 'foreign-policy-present' })
    // The guard must be non-destructive: the original bytes survive.
    expect(JSON.parse(readFileSync(policyPath, 'utf8')).organizationId).toBe('org:real-org')
  })

  it('refuses when the existing file is not parseable either', () => {
    const root = temporaryRoot()
    const policyPath = join(root, 'trial-organization-policy.json')
    writeFileSync(policyPath, 'not json at all')
    const outcome = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: policyPath } as never,
      template: template(),
      now: new Date('2026-10-18T00:00:00.000Z'),
    })
    expect(outcome).toEqual({ state: 'refused', reason: 'foreign-policy-present' })
    expect(readFileSync(policyPath, 'utf8')).toBe('not json at all')
  })

  it('refuses to renew an expired trial policy on the next launch', () => {
    // Without this guard every restart buys another 30 days, so the "finite window" is fiction.
    const root = temporaryRoot()
    const policyPath = join(root, 'trial-organization-policy.json')
    const paths = { trialOrganizationPolicyFile: policyPath } as never
    const start = new Date('2026-10-18T00:00:00.000Z')
    expect(provisionTrialPolicy({ paths, template: template(), now: start })).toEqual({ state: 'written' })
    const expiredAt = new Date(start.getTime() + (TRIAL_POLICY_DAYS + 1) * 24 * 60 * 60 * 1000)
    expect(provisionTrialPolicy({ paths, template: template(), now: expiredAt }))
      .toEqual({ state: 'refused', reason: 'trial-policy-expired' })
    // The expired window must survive: nothing is rewritten.
    expect(JSON.parse(readFileSync(policyPath, 'utf8')).validFrom).toBe(start.toISOString())
  })

  it('refuses when an ours-looking policy has an unparseable window', () => {
    const root = temporaryRoot()
    const policyPath = join(root, 'trial-organization-policy.json')
    writeFileSync(policyPath, JSON.stringify({
      ...template(),
      validFrom: '2026-10-18T00:00:00.000Z',
      expiresAt: 'not-a-date',
    }))
    const outcome = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: policyPath } as never,
      template: template(),
      now: new Date('2026-10-18T00:00:00.000Z'),
    })
    expect(outcome).toEqual({ state: 'refused', reason: 'trial-policy-expired' })
  })

  it('replaces a policy this seam wrote on a previous launch', () => {
    const root = temporaryRoot()
    const policyPath = join(root, 'trial-organization-policy.json')
    const paths = { trialOrganizationPolicyFile: policyPath } as never
    provisionTrialPolicy({ paths, template: template(), now: new Date('2026-10-18T00:00:00.000Z') })
    // Inside the window: a live trial root keeps working across restarts.
    const second = provisionTrialPolicy({
      paths, template: template(), now: new Date('2026-11-01T00:00:00.000Z'),
    })
    expect(second).toEqual({ state: 'written' })
    expect(JSON.parse(readFileSync(policyPath, 'utf8')).validFrom).toBe('2026-11-01T00:00:00.000Z')
  })

  // TRT-1: the check and the use must agree about which inode they mean. On a root the
  // caller can already write, a symlink swapped in is otherwise a way to make this seam
  // write outside the data root.
  it('refuses a policy path that is a symlink, and leaves the target untouched', () => {
    const root = temporaryRoot()
    const outside = mkdtempSync(join(tmpdir(), 'trial-outside-'))
    created.push(outside)
    const target = join(outside, 'escaped.json')
    writeFileSync(target, '{"outside":true}')
    const before = readFileSync(target, 'utf8')
    const policyPath = join(root, 'trial-organization-policy.json')
    symlinkSync(target, policyPath)

    const outcome = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: policyPath } as never,
      template: template(),
      now: new Date('2026-10-18T00:00:00.000Z'),
    })
    expect(outcome).toEqual({ state: 'refused', reason: 'foreign-policy-present' })
    // The point of the guard: nothing was written THROUGH the link.
    expect(readFileSync(target, 'utf8')).toBe(before)
  })

  it('refuses a policy path that is a directory rather than a plain file', () => {
    const root = temporaryRoot()
    const policyPath = join(root, 'trial-organization-policy.json')
    mkdirSync(policyPath)
    const outcome = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: policyPath } as never,
      template: template(),
      now: new Date('2026-10-18T00:00:00.000Z'),
    })
    expect(outcome).toEqual({ state: 'refused', reason: 'foreign-policy-present' })
  })
})

describe('the artifact trial marker is read from packaged metadata', () => {
  it('reads true only from an explicit boolean field', () => {
    const root = temporaryRoot()
    const metaPath = join(root, 'sage-build.json')
    writeFileSync(metaPath, JSON.stringify({ product: { trialBuild: true } }))
    expect(readArtifactTrialBuild(metaPath)).toBe(true)
  })

  it('treats a truthy non-boolean as absent', () => {
    const root = temporaryRoot()
    const metaPath = join(root, 'sage-build.json')
    writeFileSync(metaPath, JSON.stringify({ product: { trialBuild: 'true' } }))
    expect(readArtifactTrialBuild(metaPath)).toBe(false)
  })

  it('fails closed when the metadata is missing or unreadable', () => {
    const root = temporaryRoot()
    expect(readArtifactTrialBuild(join(root, 'absent.json'))).toBe(false)
    const broken = join(root, 'broken.json')
    writeFileSync(broken, 'not json')
    expect(readArtifactTrialBuild(broken)).toBe(false)
  })
})

describe('the template path resolves in both runtime shapes', () => {
  it('points at the shell config directory when unpackaged', () => {
    const resolved = trialPolicyTemplatePath({
      isPackaged: false,
      resourcesPath: '/nonexistent/Resources',
      shellRoot: '/shell',
    })
    expect(resolved).toBe('/shell/config/trial-organization-policy.template.json')
  })

  it('points beside the profile template when packaged', () => {
    const resolved = trialPolicyTemplatePath({
      isPackaged: true,
      resourcesPath: '/app/Contents/Resources',
      shellRoot: '/shell',
    })
    expect(resolved).toBe('/app/Contents/Resources/trial-organization-policy.template.json')
  })

  it('resolves to a file that actually exists in this checkout', () => {
    // The lesson from the first cut: a correct-looking path arithmetic can point at a directory
    // that does not exist. Assert existence, not just the shape of the string.
    const shellRoot = fileURLToPath(new URL('..', import.meta.url))
    const resolved = trialPolicyTemplatePath({
      isPackaged: false,
      resourcesPath: '/nonexistent/Resources',
      shellRoot,
    })
    expect(existsSync(resolved), `${resolved} must exist`).toBe(true)
  })
})

describe('the shipped template grants only what the trial loop needs', () => {
  const shipped = JSON.parse(
    readFileSync(new URL('../config/trial-organization-policy.template.json', import.meta.url), 'utf8'),
  ) as TrialPolicyTemplate

  it('has no time window of its own — the provisioner supplies it', () => {
    expect(shipped).not.toHaveProperty('validFrom')
    expect(shipped).not.toHaveProperty('expiresAt')
  })

  it('grants every session control the action table registers, as external-write where the table says so', () => {
    // Owner decision 2026-10-31 (ADR-0429 D3, superseding the 2026-10-18 "minimal set"): the trial
    // loop must reach stop/resume/approval/pending/queue, because those are the controls
    // a real user presses while a turn is running. Every one of them was already implemented in
    // action-authority-table.ts; the template was the only thing withholding them, so a packaged
    // trial build answered protected-effect-denied on buttons the UI already renders.
    // ADR-0474: session.correction.submit left the table with the corrections surface.
    // ADR-0475: draft.kickoff-plan joins as external-write — the draft goal text leaves the
    // device for a model turn, a second grant independent of convert's create-matter.
    // ADR-0489 (T18): schedule.create / schedule.delete join as external-write on session.queue —
    // the reminder surface the UI renders must be admitted, not protected-effect-denied.
    const external = shipped.grants.filter((grant) => grant.effectClass === 'external-write')
    expect(external.map((grant) => grant.operation).sort()).toEqual([
      'create-matter',
      'draft.kickoff-plan',
      'schedule.create',
      'schedule.delete',
      'session.approval.answer',
      'session.approval.withdraw',
      'session.queue.edit',
      'session.queue.remove',
      'session.send',
      'session.stop',
    ])
  })

  it('still withholds start-attempt — its scope is a legacy fixture, not a trial capability', () => {
    // start-attempt is the one in-table operation that stays out. Its actionScope is
    // `shopify.orders.read` and its effectClass is external-read: a legacy fixture action, not
    // part of any trial journey. Granting it would widen the trial policy to an unrelated scope.
    const operations = shipped.grants.map((grant) => grant.operation)
    expect(operations).not.toContain('start-attempt')
  })

  // Owner decision 2026-10-27 (第二次): the four matter.admin commands are granted in trial.
  // They were already defined in action-authority-table.ts as local-write; the template was the
  // only thing missing, which is why O04 admin.rename / archive / batch answered
  // protected-effect-denied on a real run.
  it('grants the four matter.admin commands, and only those, as local-write', () => {
    const adminGrants = shipped.grants.filter((grant) => grant.operation.startsWith('matter.admin.'))
    expect(adminGrants.map((grant) => grant.operation).sort()).toEqual([
      'matter.admin.archive',
      'matter.admin.batch',
      'matter.admin.rename',
      'matter.admin.restore',
    ])
    for (const grant of adminGrants) {
      expect(grant.effectClass, `${grant.operation} must stay local-write`).toBe('local-write')
      expect(grant.actionScope).toBe('matter.admin')
    }
  })

  it('declares no duplicate (roleRef, operation, actionScope) triple', () => {
    const keys = shipped.grants.map((grant) => `${grant.roleRef}|${grant.operation}|${grant.actionScope}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('carries the trial banner text the window renders', () => {
    expect(TRIAL_BANNER_TEXT).toContain('试用模式')
    expect(TRIAL_BANNER_TEXT).toContain('不是生产安全边界')
  })
})

describe('the trial workspace path stands in for the picker only in trial mode', () => {
  const root = '/Users/operator/Library/Application Support/Sage'

  it('is ignored when trial mode is not active', async () => {
    // The picker must still run: an environment variable cannot supply a workspace outside trial.
    expect(await decideTrialWorkspace({
      trialActive: false,
      env: { SAGE_TRIAL_WORKSPACE: '/Users/operator/project' },
      sageRoot: root,
    })).toEqual({ state: 'not-trial' })
  })

  it('accepts a path the operator supplied through the launching environment', async () => {
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: '/Users/operator/project' },
      sageRoot: root,
    })).toEqual({ state: 'accepted', path: '/Users/operator/project' })
  })

  it('treats an empty value as absent so the native picker still runs', async () => {
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: '' },
      sageRoot: root,
    })).toEqual({ state: 'absent' })
    expect(readTrialWorkspace({})).toBeUndefined()
  })

  it('refuses the data root itself', async () => {
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: root },
      sageRoot: root,
    })).toEqual({ state: 'refused', reason: 'trial-workspace-overlaps-root' })
  })

  it('refuses an ancestor of the data root', async () => {
    // Handing the product its own storage parent as a working directory is the same defect one
    // level up.
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: '/Users/operator/Library/Application Support' },
      sageRoot: root,
    })).toEqual({ state: 'refused', reason: 'trial-workspace-overlaps-root' })
  })

  it('refuses a descendant of the data root', async () => {
    // The mirror of the ancestor case, and the one that actually breaks isolation: the trial
    // workspace becomes the session's `workspace-write` boundary, so a path inside the data
    // root would let a session write into Sage's own generations, receipts and matter store.
    for (const descendant of [`${root}/harness`, `${root}/data`, `${root}/harness/profiles`]) {
      expect(await decideTrialWorkspace({
        trialActive: true,
        env: { SAGE_TRIAL_WORKSPACE: descendant },
        sageRoot: root,
      }), `descendant ${descendant}`).toEqual({ state: 'refused', reason: 'trial-workspace-overlaps-root' })
    }
  })

  it('refuses a descendant when the overlap only shows after realpath', async () => {
    // The lexical pass cannot see through a symlink; the physical pass must, and it must use the
    // same two-way rule. Otherwise retargeting a link between the two resolutions re-opens the
    // hole the lexical check just closed.
    const link = '/Users/operator/trial-link'
    const realpath = async (path: string): Promise<string> => {
      if (path === link) return `${root}/data`
      if (path === root) return root
      return path
    }
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: link },
      sageRoot: root,
      realpath,
    })).toEqual({ state: 'refused', reason: 'trial-workspace-overlaps-root' })
  })

  it('still accepts a sibling directory outside the data root', async () => {
    // Positive control: the two-way rule must not swallow ordinary paths.
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: '/Users/operator/projects/sage-work' },
      sageRoot: root,
    })).toEqual({ state: 'accepted', path: '/Users/operator/projects/sage-work' })
  })

  it('leaves a relative path to the existing admission check', async () => {
    // This seam judges overlap only; shape stays in one place (workspace-adoption).
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: 'relative/project' },
      sageRoot: root,
    })).toEqual({ state: 'accepted', path: 'relative/project' })
  })

  it('catches an overlap that only the physical path reveals', async () => {
    // /tmp resolves to /private/tmp on this platform. A lexical-only check would let a workspace
    // of /tmp stand in for a root physically under /private/... .
    const physical = async (path: string): Promise<string> =>
      (path === '/tmp' ? '/private/tmp' : path)
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: '/tmp' },
      sageRoot: '/private/tmp/sage-root',
      realpath: physical,
    })).toEqual({ state: 'refused', reason: 'trial-workspace-overlaps-root' })
  })

  it('accepts a sibling that resolves elsewhere', async () => {
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: '/Users/operator/project' },
      sageRoot: root,
      realpath: async (path) => path,
    })).toEqual({ state: 'accepted', path: '/Users/operator/project' })
  })
})

describe('the trial-root marker decides whether a launch may touch the root', () => {
  const absent = { state: 'absent' } as TrialRootMarker
  const trial = { state: 'trial', createdAt: '2026-10-18T00:00:00.000Z' } as TrialRootMarker
  const invalid = { state: 'invalid', reason: 'mode' } as TrialRootMarker

  it('accepts trial mode on a root with no marker, profile or policy', () => {
    expect(decideTrialRoot({
      trialActive: true, isPackaged: false, marker: absent, hasActiveProfile: false, hasPolicy: false, hasTrialPolicy: false,
    })).toEqual({ state: 'accepted', marker: 'absent' })
  })

  it('accepts a trial restart on a root that already carries the marker', () => {
    expect(decideTrialRoot({
      trialActive: true, isPackaged: true, marker: trial, hasActiveProfile: true, hasPolicy: false, hasTrialPolicy: true,
    })).toEqual({ state: 'accepted', marker: 'present' })
  })

  it('accepts a production launch on a root with no marker', () => {
    expect(decideTrialRoot({
      trialActive: false, isPackaged: true, marker: absent, hasActiveProfile: true, hasPolicy: true, hasTrialPolicy: false,
    })).toEqual({ state: 'accepted', marker: 'absent' })
  })

  it('refuses a production launch on a root that carries the trial marker', () => {
    // The residual defect: a production launch used to read the trial-generated policy and bind
    // its grants to whatever identity signed in.
    expect(decideTrialRoot({
      trialActive: false, isPackaged: true, marker: trial, hasActiveProfile: true, hasPolicy: false, hasTrialPolicy: true,
    })).toEqual({ state: 'refused', reason: 'trial-root-marker-present' })
  })

  it('refuses trial mode when the marker does not parse exactly', () => {
    expect(decideTrialRoot({
      trialActive: true, isPackaged: false, marker: invalid, hasActiveProfile: false, hasPolicy: false, hasTrialPolicy: false,
    })).toEqual({ state: 'refused', reason: 'trial-root-marker-invalid' })
  })

  it('refuses a production launch when the marker is invalid', () => {
    // Treating a malformed marker as absent would make editing its contents a way to re-open a
    // trial root as production.
    expect(decideTrialRoot({
      trialActive: false, isPackaged: true, marker: invalid, hasActiveProfile: true, hasPolicy: true, hasTrialPolicy: false,
    })).toEqual({ state: 'refused', reason: 'trial-root-marker-invalid' })
  })

  it('refuses a packaged trial build on a production root that has a profile but no policy and no marker', () => {
    // This is the state trial mode used to claim silently. A profile with no policy is what a
    // production install looks like before the operator provisions one.
    expect(decideTrialRoot({
      trialActive: true, isPackaged: true, marker: absent, hasActiveProfile: true, hasPolicy: false, hasTrialPolicy: false,
    })).toEqual({ state: 'refused', reason: 'production-root-detected' })
  })

  it('accepts an unpackaged trial run on a materialized development root', () => {
    // scripts/materialize.mjs always writes an active profile and no policy, so the production
    // root shape is the NORMAL dev shape. Refusing it would break every unpackaged trial run.
    expect(decideTrialRoot({
      trialActive: true, isPackaged: false, marker: absent, hasActiveProfile: true, hasPolicy: false, hasTrialPolicy: false,
    })).toEqual({ state: 'accepted', marker: 'absent' })
  })
})

describe('the marker file is exact and refuses symlinks', () => {
  it('writes 0600 and keeps the original createdAt across restarts', () => {
    const root = temporaryRoot()
    prepareTrialRoot({ paths: trialPaths(root), template: template(), now: new Date('2026-10-18T00:00:00.000Z') })
    const markerPath = join(root, TRIAL_ROOT_MARKER_FILE)
    expect(JSON.parse(readFileSync(markerPath, 'utf8'))).toEqual({
      schemaVersion: TRIAL_ROOT_MARKER_SCHEMA,
      mode: 'trial',
      createdAt: '2026-10-18T00:00:00.000Z',
    })
    expect(statSync(markerPath).mode & 0o777).toBe(0o600)
    // A restart must not rewrite history: the claim time is evidence.
    prepareTrialRoot({ paths: trialPaths(root), template: template(), now: new Date('2026-11-01T00:00:00.000Z') })
    expect(JSON.parse(readFileSync(markerPath, 'utf8')).createdAt).toBe('2026-10-18T00:00:00.000Z')
  })

  it('reports a symlink and a malformed body as invalid, never as absent', () => {
    const root = temporaryRoot()
    const target = join(root, 'elsewhere.json')
    writeFileSync(target, JSON.stringify({ schemaVersion: TRIAL_ROOT_MARKER_SCHEMA, mode: 'trial', createdAt: '2026-10-18T00:00:00.000Z' }))
    symlinkSync(target, join(root, TRIAL_ROOT_MARKER_FILE))
    expect(readTrialRootMarker(root).state).toBe('invalid')
    rmSync(join(root, TRIAL_ROOT_MARKER_FILE))
    writeFileSync(join(root, TRIAL_ROOT_MARKER_FILE), JSON.stringify({ schemaVersion: TRIAL_ROOT_MARKER_SCHEMA, mode: 'production' }))
    expect(readTrialRootMarker(root).state).toBe('invalid')
  })
})

describe('a legacy trial policy migrates out of the production path', () => {
  it('renames the old policy and writes the marker', () => {
    const root = temporaryRoot()
    const paths = trialPaths(root)
    const legacy = buildTrialPolicy(template(), new Date('2026-10-18T00:00:00.000Z'))
    writeFileSync(join(root, 'organization-policy.json'), JSON.stringify(legacy))
    expect(prepareTrialRoot({ paths, template: template(), now: new Date('2026-10-18T01:00:00.000Z') }))
      .toEqual({ state: 'ready' })
    // Rename, not copy: the two policy paths can never both hold a file.
    expect(existsSync(join(root, 'organization-policy.json'))).toBe(false)
    expect(JSON.parse(readFileSync(join(root, 'trial-organization-policy.json'), 'utf8')).policy.identity)
      .toBe(template().policy.identity)
    expect(readTrialRootMarker(root).state).toBe('trial')
  })

  it('resumes after an interrupted migration without double-writing', () => {
    // Crash between rename and marker write: the trial policy is already at its new path, so
    // only the marker is missing.
    const root = temporaryRoot()
    const paths = trialPaths(root)
    writeFileSync(join(root, 'trial-organization-policy.json'), JSON.stringify(buildTrialPolicy(template(), new Date('2026-10-18T00:00:00.000Z'))))
    expect(prepareTrialRoot({ paths, template: template(), now: new Date('2026-10-18T02:00:00.000Z') }))
      .toEqual({ state: 'ready' })
    expect(readTrialRootMarker(root).state).toBe('trial')
    expect(existsSync(join(root, 'organization-policy.json'))).toBe(false)
  })

  it('TRT-1: refuses a symlink or directory at either policy path without following or writing marker', () => {
    const root = temporaryRoot()
    const outside = temporaryRoot()
    const victim = join(outside, 'victim.json')
    writeFileSync(victim, JSON.stringify(buildTrialPolicy(template(), new Date('2026-10-18T00:00:00.000Z'))))
    const paths = trialPaths(root)
    symlinkSync(victim, paths.organizationPolicyFile)
    expect(prepareTrialRoot({ paths, template: template(), now: new Date('2026-10-18T02:00:00.000Z') }))
      .toEqual({ state: 'refused', reason: 'foreign-policy-present' })
    expect(readTrialRootMarker(root).state).toBe('absent')
    expect(existsSync(paths.trialOrganizationPolicyFile)).toBe(false)
  })

  it('TRT-4 (#5/#8): refuses a standalone foreign or expired trialOrganizationPolicyFile BEFORE writing the marker', () => {
    const root = temporaryRoot()
    const paths = trialPaths(root)
    // Foreign identity at trialOrganizationPolicyFile alone (no organizationPolicyFile):
    // prepareTrialRoot must refuse before writing trial-root.json so the root is not branded as trial.
    writeFileSync(paths.trialOrganizationPolicyFile, JSON.stringify({
      ...buildTrialPolicy(template(), new Date('2026-10-18T00:00:00.000Z')),
      policy: { identity: 'urn:sage:issuer-identity:foreign', version: '1' },
    }))
    expect(prepareTrialRoot({ paths, template: template(), now: new Date('2026-10-18T02:00:00.000Z') }))
      .toEqual({ state: 'refused', reason: 'foreign-policy-present' })
    expect(readTrialRootMarker(root).state).toBe('absent')

    // Expired trial policy at trialOrganizationPolicyFile alone: also refuses before writing marker.
    writeFileSync(paths.trialOrganizationPolicyFile, JSON.stringify(
      buildTrialPolicy(template(), new Date('2026-09-01T00:00:00.000Z')),
    ))
    expect(prepareTrialRoot({ paths, template: template(), now: new Date('2026-10-18T02:00:00.000Z') }))
      .toEqual({ state: 'refused', reason: 'trial-policy-expired' })
    expect(readTrialRootMarker(root).state).toBe('absent')
  })

  it('TRT-4 (#3): writes marker before renaming legacy policy and resumes if interrupted between marker write and rename', () => {
    const root = temporaryRoot()
    const paths = trialPaths(root)
    // Simulate a crash immediately after writeTrialRootMarker and before renameSync completed:
    // marker is present AND legacy organizationPolicyFile is still at the old path.
    writeTrialRootMarker(root, '2026-10-18T00:00:00.000Z')
    writeFileSync(paths.organizationPolicyFile, JSON.stringify(buildTrialPolicy(template(), new Date('2026-10-18T00:00:00.000Z'))))
    expect(prepareTrialRoot({ paths, template: template(), now: new Date('2026-10-18T02:00:00.000Z') }))
      .toEqual({ state: 'ready' })
    expect(existsSync(paths.organizationPolicyFile)).toBe(false)
    expect(existsSync(paths.trialOrganizationPolicyFile)).toBe(true)
    expect(readTrialRootMarker(root)).toEqual({ state: 'trial', createdAt: '2026-10-18T00:00:00.000Z' })
  })

  it('TRT-4 (#2/#8): bootstrap claims the trial root before bundled profile install and main claims before host.start()', () => {
    const entry = readFileSync(new URL('../src/main/index.ts', import.meta.url), 'utf8')
    const bootstrap = entry.slice(entry.indexOf('async function bootstrap()'))
    const claimInBootstrap = bootstrap.indexOf('claimAndProvisionTrialRootSync(paths,')
    // ADR-0518: the bundled-profile install moved inside reconcileGenerationPairingAtBoot
    // (main/runtime/generation-remint.ts) — the claim must still precede that call, and the callee
    // must still own the install itself.
    const reconcileInBootstrap = bootstrap.indexOf('await reconcileGenerationPairingAtBoot({')
    expect(claimInBootstrap).toBeGreaterThan(-1)
    expect(reconcileInBootstrap).toBeGreaterThan(claimInBootstrap)
    const remintEntry = readFileSync(new URL('../src/main/runtime/generation-remint.ts', import.meta.url), 'utf8')
    const reconcileFn = remintEntry.slice(remintEntry.indexOf('export async function reconcileGenerationPairingAtBoot'))
    expect(reconcileFn.indexOf('await installBundledProfileTemplate({')).toBeGreaterThan(-1)
    // Packaged first-launch pairing: the install seals the staged template as the remint
    // generation in-transaction (one full-tree copy), not a second clone after activation.
    expect(reconcileFn).toContain('finalizeStage:')
    expect(reconcileFn).toContain('finalizeBundledTemplateStage')

    const mainFn = entry.slice(entry.indexOf('async function main('), entry.indexOf('async function bootstrap()'))
    const claimInMain = mainFn.indexOf('claimAndProvisionTrialRootSync(paths,')
    const hostStartInMain = mainFn.indexOf('await host.start()')
    expect(claimInMain).toBeGreaterThan(-1)
    expect(claimInMain).toBeLessThan(hostStartInMain)
  })
})

describe('describeTrialRefusal (ADR-0450 D1 / 桌面审计 F-001)', () => {
  it('tells the person what happened, where the data lives and what to do; the code is only a trailing reference', () => {
    const text = describeTrialRefusal('foreign-policy-present', '/Users/x/Library/Application Support/Sage/trial-organization-policy.json')
    expect(text).toContain('正式版的组织策略')
    expect(text).toContain('/Users/x/Library/Application Support/Sage/trial-organization-policy.json')
    expect(text).toContain('处理方式')
    expect(text.indexOf('foreign-policy-present')).toBeGreaterThan(text.indexOf('处理方式'))
    expect(text.startsWith('sage shell:')).toBe(false)
  })
  it('names expiry and the unknown marker states without leaking a bare code first', () => {
    expect(describeTrialRefusal('trial-policy-expired', '/p')).toContain('已过期')
    expect(describeTrialRefusal('trial-root-marker-invalid', '/p')).toContain('无法确认')
  })
})
