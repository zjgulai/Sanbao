/**
 * Local expert directory (Figma S027/S030/S032 domain).
 *
 * Two Sage-owned JSON files under the data root:
 *
 *   $SAGE_ROOT/experts/custom-experts.json   (0600)
 *   $SAGE_ROOT/experts/teams.json            (0600)
 *
 * Custom experts are user-created directory entries (`USR-` ids). They never enter
 * `expert-registry.generated.ts` — that file is a build artifact pinned to
 * `design_only` / `productionAuthorized: false` — so a custom expert is catalogue data,
 * not a runtime grant. Teams may mix built-in registry ids and `USR-` ids; membership is
 * validated against both catalogues at write time.
 *
 * An absent file is an honest empty read. A malformed file is `unavailable`, never an
 * empty list — same contract as the knowledge-base index.
 */
import { join } from 'node:path'

import type { ExpertDirectoryWriteRequest } from '../../appservice/contracts.js'
import { mintId, readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { ACCESS_PLAN_CODE_RE } from '../../domain/access-plan-contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const CUSTOM_EXPERTS_SCHEMA = 'sage.experts.custom.v1'
export const EXPERT_TEAMS_SCHEMA = 'sage.experts.teams.v1'

export interface CustomExpertRecord {
  readonly expertId: string
  readonly name: string
  readonly role: string
  readonly duty: string
  readonly style: string
  readonly skills: readonly string[]
  readonly tools: readonly string[]
  readonly knowledge: string
  readonly group: string | null
  readonly accessPlanSource?: {
    readonly planCode: string
    readonly slug: string
    readonly version: string
  }
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ExpertTeamRecord {
  readonly teamId: string
  readonly name: string
  readonly memberRefs: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
}

export type ExpertDirectoryRead =
  | { readonly state: 'read'; readonly experts: readonly CustomExpertRecord[]; readonly teams: readonly ExpertTeamRecord[] }
  | { readonly state: 'unavailable' }

export type ExpertDirectoryWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'expert' | 'team'; readonly id: string; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

export function customExpertsPath(root: string): string {
  return join(root, DATA_FILES.expertsCustomExperts)
}

export function expertTeamsPath(root: string): string {
  return join(root, DATA_FILES.expertsTeams)
}

const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

const boundedList = (value: unknown, maxItems: number, maxLen: number): value is string[] =>
  Array.isArray(value) && value.length <= maxItems
  && value.every((item) => typeof item === 'string' && item.trim() !== '' && item.length <= maxLen)

const SAFE_EXPERT_ID = /^USR-[A-Za-z0-9]{8}$/u
const SAFE_TEAM_ID = /^TEAM-[A-Za-z0-9]{8}$/u
const SAFE_MEMBER_REF = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

function parseExpert(value: unknown): CustomExpertRecord | null {
  if (!isRecord(value)) return null
  const { expertId, name, role, duty, style, skills, tools, knowledge, group, createdAt, updatedAt } = value
  if (typeof expertId !== 'string' || !SAFE_EXPERT_ID.test(expertId)) return null
  if (!boundedText(name, 60) || !boundedText(role, 120) || !boundedText(duty, 2000)) return null
  if (typeof style !== 'string' || style.length > 2000) return null
  if (!boundedList(skills, 20, 60) || !boundedList(tools, 20, 60)) return null
  if (typeof knowledge !== 'string' || knowledge.length > 2000) return null
  if (!(group === null || (typeof group === 'string' && group.length <= 60))) return null
  let accessPlanSource: CustomExpertRecord['accessPlanSource']
  if (value.accessPlanSource !== undefined) {
    if (!isRecord(value.accessPlanSource)) return null
    const { planCode, slug, version } = value.accessPlanSource
    if (typeof planCode !== 'string' || !ACCESS_PLAN_CODE_RE.test(planCode)) return null
    if (typeof slug !== 'string' || slug.trim() === '' || slug.length > 128) return null
    if (typeof version !== 'string' || version.trim() === '' || version.length > 64) return null
    accessPlanSource = { planCode, slug: slug.trim(), version: version.trim() }
  }
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  return {
    expertId, name, role, duty, style,
    skills: skills as string[], tools: tools as string[], knowledge,
    group: group as string | null,
    ...(accessPlanSource === undefined ? {} : { accessPlanSource }),
    createdAt, updatedAt,
  }
}

function parseTeam(value: unknown): ExpertTeamRecord | null {
  if (!isRecord(value)) return null
  const { teamId, name, memberRefs, createdAt, updatedAt } = value
  if (typeof teamId !== 'string' || !SAFE_TEAM_ID.test(teamId)) return null
  if (!boundedText(name, 60)) return null
  if (!Array.isArray(memberRefs) || memberRefs.length === 0 || memberRefs.length > 64) return null
  if (!memberRefs.every((ref) => typeof ref === 'string' && SAFE_MEMBER_REF.test(ref))) return null
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  return { teamId, name, memberRefs: memberRefs as string[], createdAt, updatedAt }
}

export function readExpertDirectory(root: string): ExpertDirectoryRead {
  const experts = readEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, parseExpert)
  const teams = readEnvelope(expertTeamsPath(root), EXPERT_TEAMS_SCHEMA, parseTeam)
  if (experts === 'invalid' || teams === 'invalid') return { state: 'unavailable' }
  return {
    state: 'read',
    experts: experts === 'absent' ? [] : experts,
    teams: teams === 'absent' ? [] : teams,
  }
}

/** Built-in registry ids the directory may reference. Injected by the wiring layer so the
 *  store stays free of the generated registry import (renderer artifact boundary). */
export type BuiltinExpertIdSource = (ref: string) => boolean

export function mutateExpertDirectory(
  root: string,
  request: ExpertDirectoryWriteRequest,
  isBuiltinExpert: BuiltinExpertIdSource,
): ExpertDirectoryWriteOutcome {
  const current = readExpertDirectory(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const now = new Date().toISOString()
  const expertIds = new Set(current.experts.map((expert) => expert.expertId))
  const teamIds = new Set(current.teams.map((team) => team.teamId))

  const text = (value: unknown, max: number): string | undefined =>
    typeof value === 'string' && value.trim() !== '' && value.length <= max ? value : undefined

  if (request.kind === 'expert-create') {
    const name = text(request.name, 60)
    const role = text(request.role, 120)
    const duty = text(request.duty, 2000)
    if (name === undefined || role === undefined || duty === undefined) {
      return { state: 'rejected', code: 'expert-field-invalid', message: '专家名称、岗位名称与职责描述必填且有长度上限' }
    }
    const expertId = mintId('USR', expertIds)
    const record: CustomExpertRecord = {
      expertId,
      name,
      role,
      duty,
      style: typeof request.style === 'string' ? request.style.slice(0, 2000) : '',
      skills: (request.skills ?? []).slice(0, 20),
      tools: (request.tools ?? []).slice(0, 20),
      knowledge: typeof request.knowledge === 'string' ? request.knowledge.slice(0, 2000) : '',
      group: typeof request.group === 'string' && request.group.length <= 60 ? request.group : null,
      createdAt: now,
      updatedAt: now,
    }
    if (!writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, [...current.experts, record])) {
      return { state: 'unavailable' }
    }
    return { state: 'saved', entity: 'expert', id: expertId, savedAt: now }
  }

  if (request.kind === 'expert-update') {
    const index = current.experts.findIndex((expert) => expert.expertId === request.expertId)
    if (index === -1) return { state: 'rejected', code: 'expert-not-found', message: '专家不存在' }
    const existing = current.experts[index] as CustomExpertRecord
    const record: CustomExpertRecord = {
      ...existing,
      ...(request.name === undefined ? {} : { name: text(request.name, 60) ?? existing.name }),
      ...(request.role === undefined ? {} : { role: text(request.role, 120) ?? existing.role }),
      ...(request.duty === undefined ? {} : { duty: text(request.duty, 2000) ?? existing.duty }),
      ...(request.style === undefined ? {} : { style: request.style.slice(0, 2000) }),
      ...(request.skills === undefined ? {} : { skills: request.skills.slice(0, 20) }),
      ...(request.tools === undefined ? {} : { tools: request.tools.slice(0, 20) }),
      ...(request.knowledge === undefined ? {} : { knowledge: request.knowledge.slice(0, 2000) }),
      ...(request.group === undefined ? {} : { group: request.group === null || (typeof request.group === 'string' && request.group.length <= 60) ? request.group : existing.group }),
      updatedAt: now,
    }
    const next = [...current.experts]
    next[index] = record
    if (!writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, next)) return { state: 'unavailable' }
    return { state: 'saved', entity: 'expert', id: record.expertId, savedAt: now }
  }

  if (request.kind === 'expert-remove') {
    const next = current.experts.filter((expert) => expert.expertId !== request.expertId)
    if (next.length === current.experts.length) {
      return { state: 'rejected', code: 'expert-not-found', message: '专家不存在' }
    }
    const inTeams = current.teams.filter((team) => team.memberRefs.includes(request.expertId))
    if (inTeams.length > 0) {
      return { state: 'rejected', code: 'expert-in-team', message: `专家仍被团队引用：${inTeams.map((team) => team.name).join('、')}` }
    }
    if (!writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, next)) return { state: 'unavailable' }
    return { state: 'saved', entity: 'expert', id: request.expertId, savedAt: now }
  }

  if (request.kind === 'team-create') {
    const name = text(request.name, 60)
    if (name === undefined) return { state: 'rejected', code: 'team-field-invalid', message: '团队名称必填且有长度上限' }
    const refs = [...new Set(request.memberRefs)]
    if (refs.length === 0 || refs.length > 64 || !refs.every((ref) => SAFE_MEMBER_REF.test(ref))) {
      return { state: 'rejected', code: 'team-members-invalid', message: '成员列表为空或含非法引用' }
    }
    const unknown = refs.filter((ref) => !expertIds.has(ref) && !isBuiltinExpert(ref))
    if (unknown.length > 0) {
      return { state: 'rejected', code: 'team-member-unknown', message: `未知成员：${unknown.join('、')}` }
    }
    const teamId = mintId('TEAM', teamIds)
    const record: ExpertTeamRecord = { teamId, name, memberRefs: refs, createdAt: now, updatedAt: now }
    if (!writeEnvelope(expertTeamsPath(root), EXPERT_TEAMS_SCHEMA, [...current.teams, record])) {
      return { state: 'unavailable' }
    }
    return { state: 'saved', entity: 'team', id: teamId, savedAt: now }
  }

  if (request.kind === 'team-update') {
    const index = current.teams.findIndex((team) => team.teamId === request.teamId)
    if (index === -1) return { state: 'rejected', code: 'team-not-found', message: '团队不存在' }
    const existing = current.teams[index] as ExpertTeamRecord
    const memberRefs = request.memberRefs === undefined ? existing.memberRefs : [...new Set(request.memberRefs)]
    if (memberRefs.length === 0 || memberRefs.length > 64 || !memberRefs.every((ref) => SAFE_MEMBER_REF.test(ref))) {
      return { state: 'rejected', code: 'team-members-invalid', message: '成员列表为空或含非法引用' }
    }
    const unknown = memberRefs.filter((ref) => !expertIds.has(ref) && !isBuiltinExpert(ref))
    if (unknown.length > 0) {
      return { state: 'rejected', code: 'team-member-unknown', message: `未知成员：${unknown.join('、')}` }
    }
    const record: ExpertTeamRecord = {
      ...existing,
      ...(request.name === undefined ? {} : { name: text(request.name, 60) ?? existing.name }),
      memberRefs,
      updatedAt: now,
    }
    const next = [...current.teams]
    next[index] = record
    if (!writeEnvelope(expertTeamsPath(root), EXPERT_TEAMS_SCHEMA, next)) return { state: 'unavailable' }
    return { state: 'saved', entity: 'team', id: record.teamId, savedAt: now }
  }

  const next = current.teams.filter((team) => team.teamId !== request.teamId)
  if (next.length === current.teams.length) {
    return { state: 'rejected', code: 'team-not-found', message: '团队不存在' }
  }
  if (!writeEnvelope(expertTeamsPath(root), EXPERT_TEAMS_SCHEMA, next)) return { state: 'unavailable' }
  return { state: 'saved', entity: 'team', id: request.teamId, savedAt: now }
}

/** AP-T02 (ADR-0687 D3): idempotent custom-expert template upsert (`experts/custom-experts.json`, `0600`). */
export function upsertAccessPlanCustomExpert(
  root: string,
  input: {
    readonly planCode: string
    readonly slug: string
    readonly version: string
    readonly name: string
    readonly role: string
    readonly duty: string
    readonly style?: string
    readonly skills?: readonly string[]
    readonly tools?: readonly string[]
    readonly knowledge?: string
    readonly group?: string | null
  },
):
  | { readonly state: 'saved'; readonly id: string; readonly reused: boolean; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' } {
  const slug = input.slug.trim()
  const version = input.version.trim()
  if (!ACCESS_PLAN_CODE_RE.test(input.planCode) || slug === '' || version === '') {
    return { state: 'rejected', code: 'expert-field-invalid', message: 'AccessPlan 专家标识非法' }
  }
  const current = readExpertDirectory(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const sameVersion = current.experts.find((expert) => (
    expert.accessPlanSource?.slug === slug && expert.accessPlanSource.version === version
  ))
  if (sameVersion !== undefined) {
    return { state: 'saved', id: sameVersion.expertId, reused: true, savedAt: sameVersion.updatedAt }
  }
  const name = input.name.trim().slice(0, 60)
  const role = input.role.trim().slice(0, 120)
  const duty = input.duty.trim().slice(0, 2000)
  if (name === '' || role === '' || duty === '') {
    return { state: 'rejected', code: 'expert-field-invalid', message: '专家名称、岗位名称与职责描述必填' }
  }
  const now = new Date().toISOString()
  const existingBySlugIdx = current.experts.findIndex((expert) => expert.accessPlanSource?.slug === slug)
  const expertIds = new Set(current.experts.map((expert) => expert.expertId))
  const expertId = existingBySlugIdx !== -1
    ? current.experts[existingBySlugIdx]!.expertId
    : mintId('USR', expertIds)
  const createdAt = existingBySlugIdx !== -1 ? current.experts[existingBySlugIdx]!.createdAt : now
  const record: CustomExpertRecord = {
    expertId,
    name,
    role,
    duty,
    style: (input.style ?? '').slice(0, 2000),
    skills: (input.skills ?? []).filter((s) => s.trim() !== '').map((s) => s.slice(0, 60)).slice(0, 20),
    tools: (input.tools ?? []).filter((t) => t.trim() !== '').map((t) => t.slice(0, 60)).slice(0, 20),
    knowledge: (input.knowledge ?? '').slice(0, 2000),
    group: input.group === undefined || input.group === null ? null : input.group.slice(0, 60),
    accessPlanSource: { planCode: input.planCode, slug, version },
    createdAt,
    updatedAt: now,
  }
  const next = existingBySlugIdx !== -1
    ? current.experts.map((entry, idx) => (idx === existingBySlugIdx ? record : entry))
    : [...current.experts, record]
  if (!writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, next)) return { state: 'unavailable' }
  return { state: 'saved', id: expertId, reused: false, savedAt: now }
}

/** ADR-0581: canonical writer entry for AccessPlan ownership rollback restore. */
export function replaceCustomExperts(root: string, next: readonly CustomExpertRecord[]): boolean {
  return writeEnvelope(customExpertsPath(root), CUSTOM_EXPERTS_SCHEMA, next)
}
