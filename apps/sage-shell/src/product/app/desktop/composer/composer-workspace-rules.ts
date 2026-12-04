import { buildWorkspaceRulesGuardrailBlock, filterWorkspaceRuleCandidates } from '../../../commerce/overseas-commerce-engine.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { createDesktopFileReference, listDesktopFileCandidates, useDesktopFileReference } from './files.js'

/**
 * X-C03: the /rules probe-and-inject flow, moved out of `desktop-composer.tsx` so the
 * composer stays under the line gate. One behavior, verbatim — the args are the exact
 * composer facts the flow consumed; no new capability (P-07: the block builder stays
 * the single home in overseas-commerce-engine).
 */
export function makeWorkspaceRulesInjector(args: {
  readonly workspaceRoot: string | undefined
  readonly draft: string
  readonly matterRef: string | undefined
  readonly changeDraft: (text: string) => void
  readonly setNotice: (text: string) => void
}): () => Promise<void> {
  const { workspaceRoot, draft, matterRef, changeDraft, setNotice } = args
  return async () => {
    if (workspaceRoot === undefined || workspaceRoot === '') {
      const fallbackBlock = buildWorkspaceRulesGuardrailBlock()
      changeDraft(draft.trim() === '' ? fallbackBlock : `${draft}\n\n${fallbackBlock}`)
      setNotice('已注入内置《跨境电商四层红线规则（cross-border-guardrails.md）》。')
      return
    }
    const listing = await listDesktopFileCandidates(workspaceRoot, '')
    if (listing.state !== 'read') {
      const fallbackBlock = buildWorkspaceRulesGuardrailBlock({ workspaceRoot })
      changeDraft(draft.trim() === '' ? fallbackBlock : `${draft}\n\n${fallbackBlock}`)
      setNotice(explainRefusal('工作区候选文件未就绪', listing.code, '已注入内置跨境四层红线规则。'))
      return
    }
    const ruleCandidates = filterWorkspaceRuleCandidates(listing.entries)
    const matchedFiles: { path: string; version?: string; excerpt?: string }[] = []
    if (ruleCandidates.length > 0 && matterRef !== undefined) {
      const primary = ruleCandidates[0]!
      const refOut = await createDesktopFileReference(workspaceRoot, primary.path)
      if (refOut.kind === 'created') {
        const useOut = await useDesktopFileReference(refOut.reference.referenceId)
        if (useOut.kind === 'live') {
          matchedFiles.push({
            path: primary.path,
            version: useOut.reference.version,
            ...(useOut.text !== null ? { excerpt: useOut.text } : {}),
          })
        } else {
          matchedFiles.push({ path: primary.path, version: refOut.reference.version })
        }
      }
      for (const extra of ruleCandidates.slice(1, 4)) {
        matchedFiles.push({ path: extra.path })
      }
    }
    const block = buildWorkspaceRulesGuardrailBlock({ workspaceRoot, matchedFiles })
    changeDraft(draft.trim() === '' ? block : `${draft}\n\n${block}`)
    setNotice(matchedFiles.length > 0
      ? `已探测并注入工作区规则文件（${matchedFiles.map((f) => f.path).join(', ')}）。`
      : '已扫描工作区并注入内置《跨境电商四层红线规则》。')
  }
}
