/**
 * Wave F5 (TKT-F5-01b): Dynamic runtime derivation for `41 知识图谱` from local registered
 * knowledge bases/documents, cited experts (`expert-kb-bindings`), and linked deliverables
 * (`artifact-lineage` & `store-deliverables`).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { GraphEdgeKind, GraphEntityType } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { mintId } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { readExpertKnowledgeBindings } from './expert-kb-bindings.js'
import type {
  GraphEdgeRecord,
  GraphEntityRecord,
  GraphExpertNode,
  GraphFactRecord,
} from './graph-store.js'
import { readKnowledgeBases, readKnowledgeEntries } from './knowledge-store.js'

const MAX_DERIVED_ENTITIES = 500
const MAX_DERIVED_EDGES = 2000
const MAX_DERIVED_FACTS = 50

function deterministicGraphToken(prefix: 'GENT' | 'GEDG', seed: string, taken: Set<string>): string {
  const digest = createHash('sha256').update(seed, 'utf8').digest('hex').toUpperCase()
  for (let offset = 0; offset + 8 <= digest.length; offset += 1) {
    const candidate = `${prefix}-${digest.slice(offset, offset + 8)}`
    if (!taken.has(candidate)) {
      taken.add(candidate)
      return candidate
    }
  }
  return mintId(prefix, taken)
}

function inferEntityTypeFromKnowledgeText(title: string, content: string): GraphEntityType {
  const sample = `${title}\n${content.slice(0, 1200)}`
  if (/合规|法规|\bFDA\b|\bCE\b|\bCPC\b|\bLUCID\b|\bEPR\b|\bGDPR\b|\bUL\b|\bVAT\b|税率|包装法|\bPSE\b/iu.test(sample)) {
    return 'regulation'
  }
  if (/美国站|德国站|英国站|日本站|欧洲站|欧盟|美区|德区|站点|市场/iu.test(sample)) {
    return 'market'
  }
  if (/\bAmazon\b|亚马逊|\bShopify\b|TikTok|\bTemu\b|渠道/iu.test(sample)) {
    return 'channel'
  }
  if (/竞品|对手|标杆竞对/iu.test(sample)) {
    return 'competitor'
  }
  return 'product'
}

interface StoredLineageDeliverable {
  readonly artifactId: string
  readonly matterId: string
  readonly skuCode: string
  readonly market: string
  readonly expertId: string
  readonly title: string
  readonly fileSha256: string
  readonly approvalStatus: string
  readonly createdAt: string
}

function readRuntimeLineageDeliverables(root: string): readonly StoredLineageDeliverable[] {
  const filePath = join(root, DATA_FILES.knowledgeArtifactLineage)
  if (!existsSync(filePath)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed) || !Array.isArray(parsed.entries)) return []
    const out: StoredLineageDeliverable[] = []
    for (const raw of parsed.entries) {
      if (!isRecord(raw)) continue
      if (
        typeof raw.artifactId !== 'string'
        || typeof raw.matterId !== 'string'
        || typeof raw.skuCode !== 'string'
        || typeof raw.market !== 'string'
        || typeof raw.expertId !== 'string'
        || typeof raw.title !== 'string'
        || typeof raw.fileSha256 !== 'string'
        || typeof raw.approvalStatus !== 'string'
        || typeof raw.createdAt !== 'string'
      ) continue
      if (raw.approvalStatus === 'REJECTED') continue
      out.push({
        artifactId: raw.artifactId,
        matterId: raw.matterId,
        skuCode: raw.skuCode,
        market: raw.market,
        expertId: raw.expertId,
        title: raw.title,
        fileSha256: raw.fileSha256,
        approvalStatus: raw.approvalStatus,
        createdAt: raw.createdAt,
      })
    }
    return out
  } catch {
    return []
  }
}

interface StoredCommerceDeliverable {
  readonly artifactId: string
  readonly runId: string
  readonly workflow: string
  readonly filename: string
  readonly relativePath: string
  readonly materializedAt: string
}

function readRuntimeStoreDeliverables(root: string): readonly StoredCommerceDeliverable[] {
  const filePath = join(root, 'commerce', 'store-deliverables.v1.json')
  if (!existsSync(filePath)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed)) return []
    const rows = Array.isArray(parsed.entries) ? parsed.entries : Array.isArray(parsed.records) ? parsed.records : []
    const out: StoredCommerceDeliverable[] = []
    for (const raw of rows) {
      if (!isRecord(raw)) continue
      if (
        typeof raw.artifactId !== 'string'
        || typeof raw.runId !== 'string'
        || typeof raw.workflow !== 'string'
        || typeof raw.filename !== 'string'
        || typeof raw.relativePath !== 'string'
        || typeof raw.materializedAt !== 'string'
      ) continue
      out.push({
        artifactId: raw.artifactId,
        runId: raw.runId,
        workflow: raw.workflow,
        filename: raw.filename,
        relativePath: raw.relativePath,
        materializedAt: raw.materializedAt,
      })
    }
    return out
  } catch {
    return []
  }
}

export function deriveDynamicRuntimeKnowledgeGraph(
  root: string,
  persistedEntities: readonly GraphEntityRecord[],
  persistedEdges: readonly GraphEdgeRecord[],
  expertById: ReadonlyMap<string, GraphExpertNode>,
  nowIso: string,
): {
  readonly entities: readonly GraphEntityRecord[]
  readonly edges: readonly GraphEdgeRecord[]
  readonly coCitedExpertPairs: readonly { readonly from: string; readonly to: string; readonly at: string; readonly source: string }[]
} {
  const entities: GraphEntityRecord[] = [...persistedEntities]
  const edges: GraphEdgeRecord[] = [...persistedEdges]
  const takenEntityIds = new Set(entities.map((e) => e.entityId))
  const takenEdgeIds = new Set(edges.map((e) => e.edgeId))
  const titleToEntityId = new Map<string, string>()
  for (const existing of entities) {
    titleToEntityId.set(`${existing.type}\u001f${existing.title.toLowerCase()}`, existing.entityId)
  }
  const coCitedExpertPairs: Array<{ readonly from: string; readonly to: string; readonly at: string; readonly source: string }> = []

  const addDerivedEdge = (fromId: string, toId: string, kind: GraphEdgeKind, seed: string, createdAt: string): void => {
    if (fromId === toId || edges.length >= MAX_DERIVED_EDGES) return
    if (edges.some((e) => e.fromId === fromId && e.toId === toId && e.kind === kind)) return
    const edgeId = deterministicGraphToken('GEDG', seed, takenEdgeIds)
    edges.push({
      edgeId,
      fromId,
      toId,
      kind,
      createdAt: isIso(createdAt) ? createdAt : nowIso,
    })
  }

  const kbRead = readKnowledgeBases(root)
  const bindingsRead = readExpertKnowledgeBindings(root)
  const enabledBindings = bindingsRead.state === 'read' ? bindingsRead.entries.filter((b) => b.enabled) : []
  const bindingsByBaseId = new Map<string, typeof enabledBindings[number][]>()
  for (const binding of enabledBindings) {
    const prev = bindingsByBaseId.get(binding.baseId) ?? []
    prev.push(binding)
    bindingsByBaseId.set(binding.baseId, prev)
  }

  const docEntityByLineageArtifactId = new Map<string, string>()
  const kbDocEntities: Array<{ readonly entityId: string; readonly baseId: string; readonly textSample: string; readonly at: string }> = []
  const baseEntityById = new Map<string, string>()

  if (kbRead.state === 'read') {
    for (const base of kbRead.bases) {
      if (base.citationEnabled === false) continue
      const boundExperts = (bindingsByBaseId.get(base.baseId) ?? []).filter((b) => expertById.has(b.expertId))
      for (let i = 0; i < boundExperts.length; i += 1) {
        for (let j = i + 1; j < boundExperts.length; j += 1) {
          const left = boundExperts[i]!
          const right = boundExperts[j]!
          const at = left.updatedAt > right.updatedAt ? left.updatedAt : right.updatedAt
          coCitedExpertPairs.push({ from: left.expertId, to: right.expertId, at, source: 'knowledge-binding' })
          coCitedExpertPairs.push({ from: right.expertId, to: left.expertId, at, source: 'knowledge-binding' })
        }
      }

      const entries = base.kind === 'mcp' ? [] : (readKnowledgeEntries(root, base.baseId) ?? []).filter((e) => e.citationEnabled !== false)
      if (entries.length === 0 && boundExperts.length === 0) continue
      if (entities.length >= MAX_DERIVED_ENTITIES) break

      const baseType = inferEntityTypeFromKnowledgeText(base.name, entries.map((e) => e.title).join(' '))
      const baseAt = isIso(base.updatedAt) ? base.updatedAt : nowIso
      const baseFacts: GraphFactRecord[] = [{
        text: base.kind === 'mcp'
          ? `外部连接知识库（连接器：${base.mcpBinding?.mcpServerName ?? 'mcp'}）`
          : `本机已登记知识库（${String(entries.length)} 篇可引用文档）`,
        source: `kb:${base.baseId}`,
        at: baseAt,
        status: 'current',
      }]
      for (const bound of boundExperts.slice(0, 8)) {
        const exp = expertById.get(bound.expertId)
        baseFacts.push({
          text: `授权引用专家：${exp !== undefined ? `${exp.alias}（${bound.expertId}）` : bound.expertId}`,
          source: `expert:${bound.expertId}`,
          at: isIso(bound.updatedAt) ? bound.updatedAt : baseAt,
          status: 'current',
        })
      }

      const baseEntityId = deterministicGraphToken('GENT', `runtime:kb:${base.baseId}`, takenEntityIds)
      baseEntityById.set(base.baseId, baseEntityId)
      entities.push({
        entityId: baseEntityId,
        type: baseType,
        title: base.name.slice(0, 120),
        summary: `知识库 · ${base.name}（被绑定专家 ${String(boundExperts.length)} 位，活跃文档 ${String(entries.length)} 篇）`.slice(0, 500),
        status: 'current',
        facts: baseFacts.slice(0, MAX_DERIVED_FACTS),
        createdAt: baseAt,
        updatedAt: baseAt,
      })

      for (const entry of entries) {
        if (entities.length >= MAX_DERIVED_ENTITIES) break
        const docType = inferEntityTypeFromKnowledgeText(entry.title, entry.content)
        const docAt = isIso(entry.createdAt) ? entry.createdAt : baseAt
        const docEntityId = deterministicGraphToken('GENT', `runtime:kb-doc:${base.baseId}:${entry.entryId}`, takenEntityIds)
        const excerpt = entry.content.replace(/\s+/gu, ' ').trim().slice(0, 260)
        const docFacts: GraphFactRecord[] = [{
          text: excerpt === '' ? entry.title.slice(0, 200) : excerpt,
          source: (entry.sourceRef ?? `kb:${base.baseId}:${entry.entryId}`).slice(0, 200),
          at: docAt,
          status: 'current',
        }]
        if ((entry.citationCount ?? 0) > 0) {
          docFacts.push({
            text: `运行时累计被引用 ${String(entry.citationCount)} 次`,
            source: `kb:${base.baseId}`,
            at: docAt,
            status: 'current',
          })
        }
        for (const bound of boundExperts.slice(0, 4)) {
          const exp = expertById.get(bound.expertId)
          docFacts.push({
            text: `引用专家：${exp !== undefined ? `${exp.alias}（${bound.expertId}）` : bound.expertId}`,
            source: `expert:${bound.expertId}`,
            at: docAt,
            status: 'current',
          })
        }
        entities.push({
          entityId: docEntityId,
          type: docType,
          title: entry.title.slice(0, 120),
          summary: `来自知识库「${base.name}」的注册文档`.slice(0, 500),
          status: 'current',
          facts: docFacts.slice(0, MAX_DERIVED_FACTS),
          createdAt: docAt,
          updatedAt: docAt,
        })
        addDerivedEdge(docEntityId, baseEntityId, 'belongs-to', `runtime:edge:doc-base:${docEntityId}:${baseEntityId}`, docAt)
        kbDocEntities.push({
          entityId: docEntityId,
          baseId: base.baseId,
          textSample: `${entry.title}\n${entry.content}`,
          at: docAt,
        })
        if (entry.sourceRef?.startsWith('lineage:') === true) {
          const artId = entry.sourceRef.split(':')[1]
          if (artId !== undefined && artId !== '') {
            docEntityByLineageArtifactId.set(artId, docEntityId)
          }
        }
      }
    }
  }

  const lineageCards = readRuntimeLineageDeliverables(root)
  const expertsByMatter = new Map<string, Array<{ readonly expertId: string; readonly at: string }>>()
  for (const card of lineageCards) {
    if (entities.length >= MAX_DERIVED_ENTITIES) break
    const cardAt = isIso(card.createdAt) ? card.createdAt : nowIso
    const exp = expertById.get(card.expertId)
    const delivEntityId = deterministicGraphToken('GENT', `runtime:deliverable:${card.artifactId}`, takenEntityIds)
    const delivFacts: GraphFactRecord[] = [
      {
        text: `已登记成果交付物（SKU：${card.skuCode} · 市场：${card.market} · 状态：${card.approvalStatus}）`,
        source: `artifact:${card.artifactId}`.slice(0, 200),
        at: cardAt,
        status: 'current',
      },
      {
        text: `交付负责专家：${exp !== undefined ? `${exp.alias}（${card.expertId}）` : card.expertId}`,
        source: `expert:${card.expertId}`,
        at: cardAt,
        status: 'current',
      },
    ]
    entities.push({
      entityId: delivEntityId,
      type: 'matter',
      title: card.title.slice(0, 120),
      summary: `运行时成果 · ${card.skuCode}（${card.market}）`.slice(0, 500),
      status: 'current',
      facts: delivFacts,
      createdAt: cardAt,
      updatedAt: cardAt,
    })

    if (expertById.has(card.expertId)) {
      const mList = expertsByMatter.get(card.matterId) ?? []
      mList.push({ expertId: card.expertId, at: cardAt })
      expertsByMatter.set(card.matterId, mList)
    }

    if (card.skuCode.trim() !== '' && entities.length < MAX_DERIVED_ENTITIES) {
      const skuKey = `product\u001f${card.skuCode.trim().toLowerCase()}`
      let skuEntityId = titleToEntityId.get(skuKey)
      if (skuEntityId === undefined) {
        skuEntityId = deterministicGraphToken('GENT', `runtime:sku:${card.skuCode.trim()}`, takenEntityIds)
        titleToEntityId.set(skuKey, skuEntityId)
        entities.push({
          entityId: skuEntityId,
          type: 'product',
          title: card.skuCode.trim().slice(0, 120),
          summary: `关联商品 SKU（市场：${card.market}）`.slice(0, 500),
          status: 'current',
          facts: [{ text: `关联成果：${card.title.slice(0, 160)}`, source: `artifact:${card.artifactId}`, at: cardAt, status: 'current' }],
          createdAt: cardAt,
          updatedAt: cardAt,
        })
      }
      addDerivedEdge(delivEntityId, skuEntityId, 'belongs-to', `runtime:edge:deliv-sku:${delivEntityId}:${skuEntityId}`, cardAt)
    }

    const baseArtifactId = card.artifactId.endsWith('-KB') ? card.artifactId.slice(0, -3) : card.artifactId
    const promotedDocId = docEntityByLineageArtifactId.get(card.artifactId) ?? docEntityByLineageArtifactId.get(baseArtifactId)
    if (promotedDocId !== undefined) {
      addDerivedEdge(delivEntityId, promotedDocId, 'references', `runtime:edge:deliv-doc:${delivEntityId}:${promotedDocId}`, cardAt)
    }
    for (const doc of kbDocEntities) {
      if (card.skuCode.trim() !== '' && doc.textSample.includes(card.skuCode.trim())) {
        addDerivedEdge(delivEntityId, doc.entityId, 'references', `runtime:edge:deliv-kbmatch:${delivEntityId}:${doc.entityId}`, cardAt)
      }
    }
    const expertBoundBaseIds = enabledBindings
      .filter((b) => b.expertId === card.expertId)
      .map((b) => baseEntityById.get(b.baseId))
      .filter((id): id is string => id !== undefined)
    for (const boundBaseEntityId of expertBoundBaseIds) {
      addDerivedEdge(delivEntityId, boundBaseEntityId, 'references', `runtime:edge:deliv-expertkb:${delivEntityId}:${boundBaseEntityId}`, cardAt)
    }
  }

  for (const group of expertsByMatter.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        if (group[i]!.expertId === group[j]!.expertId) continue
        const at = group[i]!.at > group[j]!.at ? group[i]!.at : group[j]!.at
        coCitedExpertPairs.push({ from: group[i]!.expertId, to: group[j]!.expertId, at, source: 'artifact-lineage' })
        coCitedExpertPairs.push({ from: group[j]!.expertId, to: group[i]!.expertId, at, source: 'artifact-lineage' })
      }
    }
  }

  for (const deliv of readRuntimeStoreDeliverables(root)) {
    if (entities.length >= MAX_DERIVED_ENTITIES) break
    const delivAt = isIso(deliv.materializedAt) ? deliv.materializedAt : nowIso
    const storeDelivId = deterministicGraphToken('GENT', `runtime:store-deliv:${deliv.artifactId}`, takenEntityIds)
    entities.push({
      entityId: storeDelivId,
      type: 'matter',
      title: deliv.filename.slice(0, 120),
      summary: `工作流成果（${deliv.workflow} · ${deliv.runId}）`.slice(0, 500),
      status: 'current',
      facts: [{
        text: `落盘路径：${deliv.relativePath}`,
        source: `run:${deliv.runId}`.slice(0, 200),
        at: delivAt,
        status: 'current',
      }],
      createdAt: delivAt,
      updatedAt: delivAt,
    })
  }

  return { entities, edges, coCitedExpertPairs }
}
