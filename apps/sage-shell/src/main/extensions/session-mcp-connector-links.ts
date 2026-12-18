/** MCP store connector read/impact ports extracted from `main-session-satellites.ts`
 *  (T-W8-01 line-budget relief). Same wiring, same deps — only the assembly moved so the
 *  session-satellite factory stays under its pinned line budget. Seller-visible behavior is
 *  unchanged: every port reads the same stores and returns the same shapes.
 *
 *  Kept inside `main/extensions/` (an already registered module directory, ADR-0560) so no
 *  module-roster entry changes. Route wiring (`capabilityWiring.mcp*`) stays in
 *  `main-session-satellites.ts`; this file only owns the local-store lookups behind it. */
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { createAutomationStore } from '../domain/automation-store.js'
import { connectorWorkflowSlugs } from '../domain/connector-workflow-impact.js'
import { createPlaybookStore } from '../knowledge/playbook-store.js'
import {
  canonicalMcpRecommendationKey,
  loadStaticExpertKbRecommendations,
  resolveAllExpertKnowledgeBindings,
  setExpertKnowledgeBinding,
} from '../knowledge/expert-kb-bindings.js'
import { createMcpKnowledgeBase, deleteKnowledgeBaseBinding, readKnowledgeBases } from '../knowledge/knowledge-store.js'
import { readConnectorBoundExperts } from './connector-registry.js'
import { readMcpMetadata } from './mcp-metadata-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { SagePaths } from '../../profile/paths.js'
import type { McpAutoCreateKnowledgeBaseInput } from '../../appservice/contracts.js'

/** Internal key normalisation shared by the lookups below (never seller copy). */
const normalizeMcpKey = (name: string): string => name.trim().toLowerCase().replace(/-/g, '_')

/** T-W7-02: workflow_ref automations and installed Playbook steps that name this connector.
 *  No first-class connector-ref column exists locally; empty is the honest fact. */
function workflowSlugsForConnector(paths: SagePaths, serverName: string): readonly string[] {
  try {
    const metadata = readMcpMetadata(paths.root)
    const entry = metadata.state === 'read'
      ? metadata.entries.find((candidate) => candidate.serverName === serverName)
      : undefined
    const automations = createAutomationStore({
      definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
      runsFile: join(paths.root, DATA_FILES.automationRuns),
      now: () => new Date().toISOString(),
      nextId: () => randomUUID(),
      randomKey: () => randomBytes(32),
    }).read()
    const playbooks = createPlaybookStore({
      filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
      runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
      now: () => new Date().toISOString(),
      nextId: () => randomUUID(),
    }).list()
    return connectorWorkflowSlugs(
      automations?.definitions ?? [],
      playbooks.state === 'read' ? playbooks.playbooks : [],
      {
        serverName,
        ...(entry?.connectionId === undefined ? {} : { connectionId: entry.connectionId }),
        ...(entry?.connectorType === undefined ? {} : { connectorType: entry.connectorType }),
        ...(entry?.accountId === undefined ? {} : { accountId: entry.accountId }),
      },
    )
  } catch {
    return []
  }
}

/** The five local-store ports `createMcpStore` consumes. Pure reads plus the explicit
 *  auto-create/delete writes; no route declarations here. */
export function createMcpConnectorLinkPorts({ paths }: { readonly paths: SagePaths }) {
  const boundBasesFor = (serverName: string) => {
    const read = readKnowledgeBases(paths.root)
    if (read.state !== 'read') return undefined
    const wanted = normalizeMcpKey(serverName)
    return read.bases.filter((b) => (
      b.kind === 'mcp'
      && b.mcpBinding !== undefined
      && b.mcpBinding.connectorRemoved !== true
      && normalizeMcpKey(b.mcpBinding.mcpServerName) === wanted
    ))
  }

  return {
    findBoundKnowledgeBaseId: (serverName: string): string | null => {
      const matched = boundBasesFor(serverName)
      return matched?.[0]?.baseId ?? null
    },
    findBoundKnowledgeBaseIds: (serverName: string): readonly string[] | undefined => boundBasesFor(serverName)?.map((b) => b.baseId),
    findConnectorImpact: (serverName: string): { readonly expertIds: readonly string[], readonly workflowSlugs: readonly string[] } | undefined => {
      const read = readKnowledgeBases(paths.root)
      const expertIds = new Set<string>(readConnectorBoundExperts(paths.root, serverName))
      if (read.state === 'read') {
        const wanted = normalizeMcpKey(serverName)
        const boundBaseIds = new Set(read.bases
          .filter((b) => (
            b.kind === 'mcp'
            && b.mcpBinding !== undefined
            && b.mcpBinding.connectorRemoved !== true
            && normalizeMcpKey(b.mcpBinding.mcpServerName) === wanted
          ))
          .map((b) => b.baseId))
        for (const binding of resolveAllExpertKnowledgeBindings(paths.root, read.bases)) {
          if (binding.baseId !== null && boundBaseIds.has(binding.baseId) && binding.enabled) {
            expertIds.add(binding.expertId)
          }
        }
      }
      return { expertIds: [...expertIds].sort((a, b) => a.localeCompare(b, 'en')), workflowSlugs: workflowSlugsForConnector(paths, serverName) }
    },
    onAutoCreateKnowledgeBase: (serverName: string, autoKb: McpAutoCreateKnowledgeBaseInput): string | undefined => {
      const wanted = normalizeMcpKey(serverName)
      const existing = boundBasesFor(serverName)?.find((b) => normalizeMcpKey(b.mcpBinding?.mcpServerName ?? '') === wanted)
      let baseId = existing?.baseId
      if (baseId === undefined) {
        const created = createMcpKnowledgeBase(paths.root, {
          name: autoKb.name,
          mcpServerName: serverName,
          scope: 'user',
          workspaceRefs: [],
          ...(autoKb.usageProtocol === undefined ? {} : { usageProtocol: autoKb.usageProtocol }),
          ...(autoKb.unavailableFallbackText === undefined ? {} : { unavailableFallbackText: autoKb.unavailableFallbackText }),
          ...(autoKb.recommendedPresetRef === undefined ? {} : { recommendedPresetRef: autoKb.recommendedPresetRef }),
        })
        if (created.state !== 'saved') return undefined
        baseId = created.baseId
      }
      if (autoKb.bindRecommendedExperts === true) {
        const recs = loadStaticExpertKbRecommendations()
        const refKey = canonicalMcpRecommendationKey(autoKb.recommendedPresetRef ?? serverName)
        const wantedCanonical = canonicalMcpRecommendationKey(serverName)
        const matchedRec = recs.find((rec) => {
          const recKey = normalizeMcpKey(rec.serverName)
          return recKey === refKey || recKey === wanted || recKey === wantedCanonical
        })
        if (matchedRec !== undefined) {
          for (const seat of matchedRec.seats) {
            setExpertKnowledgeBinding(paths.root, {
              expertId: seat.expertId,
              baseId,
              role: seat.role,
              enabled: true,
              origin: 'recommended',
            })
          }
        }
      }
      return baseId
    },
    onServerDeleted: (serverName: string): void => {
      deleteKnowledgeBaseBinding(paths.root, serverName)
    },
  }
}
