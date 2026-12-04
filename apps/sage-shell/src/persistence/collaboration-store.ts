/**
 * Collaboration store (QDR.P07 / P08 / P09 / O12): Project 与 Issue 的本地持久化。
 *
 * 存储形态沿用 `knowledge-store.ts` 的范式：单一 Sage-owned JSON 文件，0600，写在 0700 root 内。
 *
 *   $SAGE_ROOT/collaboration/index.json   (0600)
 *
 * 诚实读数规则（与 knowledge 存储一致，不能折扣）：
 *  - 文件不存在 = 诚实的空集合（store 可用，持有 0 条）。
 *  - 文件损坏 / 不可读 / 是符号链接 / 不是普通文件 = `unavailable`，**不得**读成空集合。
 *    「没有 provider」不能被说成「没有项目」——这正是 fixture-not-business 要消除的那种谎。
 *
 * 写入是原子的：写临时文件 -> fsync -> rename。中途崩溃不会留下半份索引。
 */
import { closeSync, constants, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  CollaborationEntityError,
  createDiscussion,
  createIssue,
  createProject,
  createWorkItem,
  transitionDiscussion,
  transitionIssue,
  transitionProject,
  type DiscussionRecord,
  type DiscussionStatus,
  type WorkItemKind,
  type WorkItemRecord,
  type IssueRecord,
  type IssueStatus,
  type ProjectRecord,
  type ProjectStatus,
} from '../domain/collaboration.js'
import { isRecord } from '../base/record.js'
import { writeAtomicJson0600Fsync } from './atomic-json-store.js'
import { DATA_FILES } from './data-files.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const COLLABORATION_SCHEMA = 'sage.collaboration.index.v1'

export interface CollaborationIndex {
  readonly schema: typeof COLLABORATION_SCHEMA
  readonly projects: readonly ProjectRecord[]
  readonly issues: readonly IssueRecord[]
  readonly discussions: readonly DiscussionRecord[]
  readonly workItems: readonly WorkItemRecord[]
}

export type CollaborationRead =
  | {
    readonly state: 'read'
    readonly projects: readonly ProjectRecord[]
    readonly issues: readonly IssueRecord[]
    readonly discussions: readonly DiscussionRecord[]
    readonly workItems: readonly WorkItemRecord[]
  }
  | { readonly state: 'unavailable'; readonly reason: 'collaboration-store-unavailable' }

export function collaborationIndexPath(root: string): string {
  return join(root, DATA_FILES.collaborationIndex)
}

function readIndexFile(path: string): CollaborationRead {
  let stat
  try {
    stat = lstatSync(path)
  } catch (error) {
    // 只有 ENOENT 才是「诚实的空集合」。其它 errno（EACCES、ELOOP、EIO…）都是不可用。
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { state: 'read', projects: [], issues: [], discussions: [], workItems: [] }
    }
    return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
  }

  let fd: number | undefined
  try {
    fd = openSync(path, O_RDONLY | O_NOFOLLOW)
    const bytes = readFileSync(fd)
    const raw = bytes.toString('utf8')
    if (!Buffer.from(raw, 'utf8').equals(bytes)) {
      return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schema !== COLLABORATION_SCHEMA) {
      return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
    }
    if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.issues)) {
      return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
    }
    if (
      (parsed.discussions !== undefined && !Array.isArray(parsed.discussions))
      || (parsed.workItems !== undefined && !Array.isArray(parsed.workItems))
    ) {
      return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
    }
    const discussions = Array.isArray(parsed.discussions) ? parsed.discussions as readonly DiscussionRecord[] : []
    const workItems = Array.isArray(parsed.workItems) ? parsed.workItems as readonly WorkItemRecord[] : []
    if (
      parsed.projects.some((entry) => !isRecord(entry))
      || parsed.issues.some((entry) => !isRecord(entry))
      || discussions.some((entry) => !isRecord(entry))
      || workItems.some((entry) => !isRecord(entry))
    ) {
      return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
    }
    return {
      state: 'read',
      projects: parsed.projects as readonly ProjectRecord[],
      issues: parsed.issues as readonly IssueRecord[],
      discussions,
      workItems,
    }
  } catch {
    return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** 原子写入：临时文件 -> fsync -> rename。失败时删除临时文件并抛出。 */
function writeIndexFile(path: string, index: CollaborationIndex): void {
  const written = writeAtomicJson0600Fsync(path, index)
  if (!written.ok) throw new Error('collaboration-store-write-failed')
}

export type CollaborationMutationResult<T> =
  | { readonly state: 'committed'; readonly value: T }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable'; readonly reason: 'collaboration-store-unavailable' }

type MutationOutcome<T> =
  | { readonly state: 'ok'; readonly next: CollaborationIndex; readonly value: T }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }

function withIndex<T>(
  root: string,
  mutate: (index: CollaborationIndex) => MutationOutcome<T>,
): CollaborationMutationResult<T> {
  const read = readIndexFile(collaborationIndexPath(root))
  if (read.state === 'unavailable') return read
  const current: CollaborationIndex = { schema: COLLABORATION_SCHEMA, projects: read.projects, issues: read.issues, discussions: read.discussions, workItems: read.workItems }
  const result = mutate(current)
  if (result.state === 'rejected') return result
  try {
    writeIndexFile(collaborationIndexPath(root), result.next)
  } catch {
    return { state: 'unavailable', reason: 'collaboration-store-unavailable' }
  }
  return { state: 'committed', value: result.value }
}

/** 域内错误转成拒绝；其它异常向上抛，不吞。 */
function guard<T>(run: () => MutationOutcome<T>): MutationOutcome<T> {
  try {
    return run()
  } catch (error) {
    if (error instanceof CollaborationEntityError) {
      return { state: 'rejected', code: error.code, message: error.message }
    }
    throw error
  }
}

export function readCollaboration(root: string): CollaborationRead {
  return readIndexFile(collaborationIndexPath(root))
}

export interface CreateProjectCommand {
  readonly projectId: string
  readonly title: string
  readonly summary?: string
  readonly status?: ProjectStatus
  readonly now: string
}

export function addProject(root: string, command: CreateProjectCommand): CollaborationMutationResult<ProjectRecord> {
  return withIndex(root, index => guard(() => {
    const project = createProject(command, index.projects)
    return { state: 'ok', next: { ...index, projects: [...index.projects, project] }, value: project }
  }))
}

export interface TransitionProjectCommand {
  readonly projectId: string
  readonly status: ProjectStatus
  readonly now: string
}

export function moveProject(root: string, command: TransitionProjectCommand): CollaborationMutationResult<ProjectRecord> {
  return withIndex(root, index => guard(() => {
    const found = index.projects.find(project => project.projectId === command.projectId)
    if (found === undefined) {
      return { state: 'rejected', code: 'not-found', message: `project ${command.projectId} not found` }
    }
    const updated = transitionProject(found, command.status, command.now)
    return {
      state: 'ok',
      next: { ...index, projects: index.projects.map(project => project.projectId === updated.projectId ? updated : project) },
      value: updated,
    }
  }))
}

export interface CreateIssueCommand {
  readonly issueId: string
  readonly projectId: string
  readonly title: string
  readonly summary?: string
  readonly status?: IssueStatus
  readonly now: string
}

export function addIssue(root: string, command: CreateIssueCommand): CollaborationMutationResult<IssueRecord> {
  return withIndex(root, index => guard(() => {
    const issue = createIssue(command, index.issues, index.projects)
    return { state: 'ok', next: { ...index, issues: [...index.issues, issue] }, value: issue }
  }))
}

export interface TransitionIssueCommand {
  readonly issueId: string
  readonly status: IssueStatus
  readonly now: string
}

export function moveIssue(root: string, command: TransitionIssueCommand): CollaborationMutationResult<IssueRecord> {
  return withIndex(root, index => guard(() => {
    const found = index.issues.find(issue => issue.issueId === command.issueId)
    if (found === undefined) {
      return { state: 'rejected', code: 'not-found', message: `issue ${command.issueId} not found` }
    }
    const updated = transitionIssue(found, command.status, command.now)
    return {
      state: 'ok',
      next: { ...index, issues: index.issues.map(issue => issue.issueId === updated.issueId ? updated : issue) },
      value: updated,
    }
  }))
}

export interface CreateDiscussionCommand {
  readonly discussionId: string
  readonly title: string
  readonly summary?: string
  readonly status?: DiscussionStatus
  readonly participantCount?: number
  readonly messageCount?: number
  readonly now: string
}

export function addDiscussion(root: string, command: CreateDiscussionCommand): CollaborationMutationResult<DiscussionRecord> {
  return withIndex(root, index => guard(() => {
    const discussion = createDiscussion(command, index.discussions)
    return { state: 'ok', next: { ...index, discussions: [...index.discussions, discussion] }, value: discussion }
  }))
}

export interface TransitionDiscussionCommand {
  readonly discussionId: string
  readonly status: DiscussionStatus
  readonly now: string
}

export function moveDiscussion(root: string, command: TransitionDiscussionCommand): CollaborationMutationResult<DiscussionRecord> {
  return withIndex(root, index => guard(() => {
    const found = index.discussions.find(discussion => discussion.discussionId === command.discussionId)
    if (found === undefined) {
      return { state: 'rejected', code: 'not-found', message: `discussion ${command.discussionId} not found` }
    }
    const updated = transitionDiscussion(found, command.status, command.now)
    return {
      state: 'ok',
      next: { ...index, discussions: index.discussions.map(discussion => discussion.discussionId === updated.discussionId ? updated : discussion) },
      value: updated,
    }
  }))
}

export interface CreateWorkItemCommand {
  readonly workItemId: string
  readonly title: string
  readonly summary?: string
  readonly kind: WorkItemKind
  readonly meta?: string
  readonly now: string
}

export function addWorkItem(root: string, command: CreateWorkItemCommand): CollaborationMutationResult<WorkItemRecord> {
  return withIndex(root, index => guard(() => {
    const workItem = createWorkItem(command, index.workItems)
    return { state: 'ok', next: { ...index, workItems: [...index.workItems, workItem] }, value: workItem }
  }))
}
