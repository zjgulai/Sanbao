/**
 * Cohesive action & prop hooks for `ExtensionsPage` (keeps `extensions-page.tsx` well under 395L).
 */
import { useState, type Dispatch, type SetStateAction } from 'react'

import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import type { StoreResilienceState } from '../../../../domain/billing-account-state.js'
import type { InstalledPluginView } from '../../../plugin-inventory-projection.js'
import { createDesktopKnowledgeBase, pickDesktopSkillSource, type DesktopReadoutKnowledge } from '../client/client.js'
import { reconcileDesktopOperation, retryDesktopOperation } from '../client/external-governance.js'
import {
  readDesktopMcpServers,
  resolveKnownMcpPresetRef,
  restartDesktopMcpHost,
  revokeDesktopMcpOAuth,
  type DesktopMcpCatalog,
  type DesktopMcpServer,
} from '../lifecycle-actions.js'
import { postMarketV2Action } from '../market/market-v2-client.js'
import { writeSessionWindowBag } from '../settings/settings-view.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { readPluginInstallStatus, type ExtensionsController, type PluginInstallStatusRead } from './extensions-controller.js'
import type { LocalExtensionsMap, MarketInstallErrorState } from './extensions-failure-surfaces.js'
import type { ExtensionKind, ExtensionTab, LocalSkillPick } from './extensions-page.js'
import { EXTENSION_CATEGORY_KEY } from './extensions-page-sections.js'
import type { PluginLifecycleAction } from './installed-plugins-section.js'
import type { PresetSkill } from './preset-skills.js'
import type { AccessPlanDeepLinkTrigger } from './use-access-plan-deeplink.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'

export interface ExtensionsPageProps {
  readonly controller?: ExtensionsController
  readonly initialTab?: ExtensionTab
  readonly accessPlanTrigger?: AccessPlanDeepLinkTrigger | null
  readonly onRequestDesktopLogin?: () => void
  readonly onKnowledgeChanged?: () => void
  readonly onUseSkill?: (skill: PresetSkill) => void
  readonly onCreateViaChat?: (kind: '扩展包' | '技能') => void
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly onOpenConnectorSetup?: () => void
  readonly onReturnToSession?: () => void
  readonly storeResilience?: StoreResilienceState | null
  readonly onRetryStore?: () => void
  readonly marketPrelaunch?: boolean
  readonly initialMarketEntryId?: string | null
  readonly initialPluginId?: string | null
  readonly initialPluginReceipts?: readonly OperationStepReceipt[] | null
  readonly initialUninstallConfirm?: boolean
  readonly initialMarketInstallError?: MarketInstallErrorState | null
  readonly onOpenDiagnostics?: () => void
}

export interface LocalInstallEntryInput {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly origin: 'user'
  readonly files?: readonly { readonly path: string; readonly content: string }[]
  readonly sourceToken?: string
  readonly catalogRef?: string
}

export function useExtensionsLocalActions({
  controller,
  setLocalItems,
  setAddNote,
  setLocalSkillPick,
  setLocalSkillNote,
  setLocalName,
  setLocalId,
}: {
  readonly controller: ExtensionsController | undefined
  readonly setLocalItems: Dispatch<SetStateAction<LocalExtensionsMap>>
  readonly setAddNote: (note: string) => void
  readonly setLocalSkillPick: (pick: LocalSkillPick | null) => void
  readonly setLocalSkillNote: (note: string) => void
  readonly setLocalName: (name: string) => void
  readonly setLocalId: (id: string) => void
}) {
  const addLocalItem = (
    targetKind: ExtensionKind,
    entry: LocalInstallEntryInput,
    onRecorded?: (ok: boolean, code: string | null) => void,
  ): void => {
    if (targetKind === '扩展包') return
    const bagEntry = { id: entry.id, displayName: entry.displayName, version: entry.version, origin: entry.origin }
    setLocalItems((prev) => {
      const next = { ...prev, [targetKind]: [...prev[targetKind].filter((x) => x.id !== entry.id), bagEntry] }
      writeSessionWindowBag({ sageLocalExtensions: next })
      return next
    })
    const catKey = EXTENSION_CATEGORY_KEY[targetKind]
    if (catKey !== 'plugins') {
      void createDesktopKnowledgeBase({
        kind: 'install-extension',
        category: catKey,
        id: entry.id,
        displayName: entry.displayName,
        version: entry.version,
        ...(entry.files === undefined ? {} : { files: entry.files }),
        ...(entry.sourceToken === undefined ? {} : { sourceToken: entry.sourceToken }),
        ...(entry.catalogRef === undefined ? {} : { catalogRef: entry.catalogRef }),
      }).then((outcome) => {
        if (!outcome.ok) {
          setLocalItems((prev) => {
            const rolledBack = { ...prev, [targetKind]: prev[targetKind].filter((x) => x.id !== entry.id) }
            writeSessionWindowBag({ sageLocalExtensions: rolledBack })
            return rolledBack
          })
          setAddNote(explainRefusal('扩展声明未写入', outcome.code ?? 'knowledge-store-unavailable'))
        }
        onRecorded?.(outcome.ok, outcome.code ?? null)
        void controller?.refresh()
      })
    } else {
      void controller?.refresh()
    }
  }

  const pickSkillFolder = async (): Promise<void> => {
    setLocalSkillNote('正在选择技能文件夹…')
    const outcome = await pickDesktopSkillSource()
    if (!outcome.ok) {
      setLocalSkillPick(null)
      setLocalSkillNote(outcome.cancelled ? '' : explainRefusal('技能文件夹未生效', outcome.code ?? 'source-pick-unavailable'))
      return
    }
    setLocalSkillPick({
      dirName: outcome.dirName,
      id: outcome.id,
      version: outcome.version,
      fileCount: outcome.fileCount,
      skipped: outcome.skipped,
      token: outcome.token,
    })
    setLocalName(outcome.dirName)
    setLocalId(outcome.id ?? '')
    setLocalSkillNote(`已读取「${outcome.dirName}」：${String(outcome.fileCount)} 个文件${outcome.skipped.length > 0 ? `，跳过 ${String(outcome.skipped.length)} 个不符合安装约束的文件` : ''}。`)
  }

  const removeLocalItem = (targetKind: ExtensionKind, id: string): void => {
    setLocalItems((prev) => {
      const next = { ...prev, [targetKind]: prev[targetKind].filter((x) => x.id !== id) }
      writeSessionWindowBag({ sageLocalExtensions: next })
      return next
    })
    const catKey = EXTENSION_CATEGORY_KEY[targetKind]
    if (catKey !== 'plugins') {
      void createDesktopKnowledgeBase({ kind: 'uninstall-extension', category: catKey, id }).then((outcome) => {
        if (!outcome.ok) {
          setAddNote(explainRefusal('扩展移除未生效', outcome.code ?? 'knowledge-store-unavailable'))
        }
        void controller?.refresh()
      })
    } else {
      void controller?.refresh()
    }
  }

  return { addLocalItem, pickSkillFolder, removeLocalItem }
}

export function useExtensionsMcpActions({
  setMcpCatalog,
  setAddNote,
  onKnowledgeChanged,
}: {
  readonly setMcpCatalog: (catalog: DesktopMcpCatalog) => void
  readonly setAddNote: (note: string) => void
  readonly onKnowledgeChanged: (() => void) | undefined
}) {
  const refreshMcpCatalog = (): void => {
    void readDesktopMcpServers().then(setMcpCatalog)
    onKnowledgeChanged?.()
  }

  const handleQuickBindKb = (server: DesktopMcpServer): void => {
    const presetRef = resolveKnownMcpPresetRef(server.serverName)
    void createDesktopKnowledgeBase({
      kind: 'mcp-base-create',
      name: server.displayName ?? server.serverName,
      mcpServerName: server.serverName,
      ...(presetRef === undefined ? {} : { recommendedPresetRef: presetRef }),
    }).then((outcome) => {
      if (outcome.ok) {
        setAddNote(`已绑定「${server.displayName ?? server.serverName}」到外部知识库并关联推荐专家。`)
        refreshMcpCatalog()
      } else {
        setAddNote(explainRefusal('绑定外部知识库未生效', outcome.code ?? 'knowledge-store-unavailable'))
      }
    })
  }

  const handleRestartMcpHost = (): void => {
    void restartDesktopMcpHost(false).then(async (res) => {
      if (!res.ok && res.code === 'session-busy-confirm-required') return restartDesktopMcpHost(true)
      return res
    }).then((res) => {
      setAddNote(res.ok ? '正在重启 Sage 以挂载连接器工具…' : explainRefusal('重启未生效', res.code ?? 'mcp-store-unavailable'))
    })
  }

  const handleRevokeMcpOAuth = async (server: DesktopMcpServer) => {
    const outcome = await revokeDesktopMcpOAuth(server.serverName)
    if (outcome.kind === 'revoked') refreshMcpCatalog()
    return outcome
  }

  return { refreshMcpCatalog, handleQuickBindKb, handleRestartMcpHost, handleRevokeMcpOAuth }
}

export function useExtensionsPluginLifecycle({
  controller,
  runtimeAvailable,
  initialPluginReceipts,
  setAddNote,
  setPluginInstallStatus,
}: {
  readonly controller: ExtensionsController | undefined
  readonly runtimeAvailable: boolean
  readonly initialPluginReceipts: readonly OperationStepReceipt[] | null | undefined
  readonly setAddNote: (note: string) => void
  readonly setPluginInstallStatus: (status: PluginInstallStatusRead) => void
}) {
  const [pluginActionBusy, setPluginActionBusy] = useState(false)
  const [pluginReceipts, setPluginReceipts] = useState<readonly OperationStepReceipt[] | null | undefined>(initialPluginReceipts)
  const [pluginReceiptNotice, setPluginReceiptNotice] = useState<string | null>(null)

  const refreshInstallStatus = (): void => {
    void controller?.refresh()
    if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus)
  }

  const runPluginRetryStep = (receipt: OperationStepReceipt): void => {
    setPluginActionBusy(true)
    void retryDesktopOperation(receipt.operationId, receipt.stepKey).then((outcome) => {
      setPluginActionBusy(false)
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setPluginReceipts(parsed)
        setPluginReceiptNotice('已执行单步重试；结果以回执为准。')
        refreshInstallStatus()
        return
      }
      setPluginReceiptNotice(explainRefusal('单步重试未生效', outcome.reason))
    })
  }

  const runPluginReconcile = (receipt: OperationStepReceipt): void => {
    setPluginActionBusy(true)
    void reconcileDesktopOperation(receipt.operationId).then((outcome) => {
      setPluginActionBusy(false)
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setPluginReceipts(parsed)
        setPluginReceiptNotice('已核对结果；未重建任何对象。')
        refreshInstallStatus()
        return
      }
      setPluginReceiptNotice(explainRefusal('结果核对未完成', outcome.reason))
    })
  }

  const runPluginLifecycle = async (action: PluginLifecycleAction, plugin: InstalledPluginView): Promise<void> => {
    setPluginActionBusy(true)
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string; updatable?: boolean; enabled?: boolean; operationSteps?: unknown }>({
      action,
      name: plugin.packageName,
    })
    setPluginActionBusy(false)
    if (res === null) { setAddNote(explainRefusal('扩展包操作未生效', 'plugin-install-unavailable')); return }
    if (action === 'check-update') {
      setAddNote(res.state === 'read'
        ? (res.updatable === true ? `发现可用更新（${plugin.displayName}）。` : `已是最新版本（${plugin.displayName}）。`)
        : explainRefusal('检查更新未通过', res.code ?? 'plugin-install-unavailable'))
      return
    }
    if (res.state === 'saved' || res.state === 'accepted' || res.state === 'partial_success') {
      setPluginReceipts(Array.isArray(res.operationSteps) ? parseOperationStepReceipts(res.operationSteps) : null)
      setAddNote(res.state === 'partial_success'
        ? `${plugin.displayName} 部分步骤未完成，可在详情内单独重试失败步骤。`
        : action === 'toggle'
          ? `已${res.enabled === false ? '停用' : '启用'} ${plugin.displayName}，重启后生效。`
          : `已受理${action === 'update' ? '更新' : '卸载'} ${plugin.displayName}，重启后生效。`)
      refreshInstallStatus()
      return
    }
    setAddNote(res.message ?? explainRefusal('扩展包操作未生效', res.code ?? 'plugin-install-unavailable'))
  }

  return {
    pluginActionBusy,
    pluginReceipts,
    pluginReceiptNotice,
    setPluginReceiptNotice,
    runPluginRetryStep,
    runPluginReconcile,
    runPluginLifecycle,
  }
}
