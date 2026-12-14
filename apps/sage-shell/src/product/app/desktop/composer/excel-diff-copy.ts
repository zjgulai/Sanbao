/** T-W3-04: the user-facing words for the Excel review refusals.
 *
 * One home for the mapping so the isolated panel and the two entry points cannot tell different
 * stories about the same rejected action. Unknown codes keep a generic sentence; the code itself
 * stays in `data-reason`, never in the visible copy.
 */
const REFUSAL_TEXT: Readonly<Record<string, string>> = {
  'excel-review-unavailable': '这次审查已失效，请重新打开对比。',
  'excel-draft-tampered': '修改稿在确认前被改动，已拒绝写回；原文件没有变化。',
  'excel-original-changed': '原文件在审查期间被改动，已拒绝写回；请重新打开对比。',
  'excel-matter-mismatch': '这次审查已不属于当前任务，已拒绝写回；请重新打开对比。',
  'excel-draft-missing': '没有找到配套的 .draft.xlsx 修改稿。',
  'excel-source-not-xlsx': '只有 .xlsx 工作簿支持单元格对比。',
  'excel-source-outside-workspace': '文件不在受信工作区内，已拒绝。',
  'excel-source-path-invalid': '文件路径不合法，已拒绝。',
  'excel-workspace-untrusted': '当前任务没有受信工作区，无法打开。',
  'excel-source-missing': '原文件不存在，无法打开对比。',
  'excel-source-unreadable': '原文件读不出来。',
  'excel-draft-unreadable': '修改稿读不出来。',
  'excel-write-failed': '写回没有完成；原文件保持原样。',
  'excel-diff-window-unavailable': '审查窗口不可用。',
  'excel-diff-unavailable': '本机还没有可用的审查引擎。',
  'excel-matter-required': '缺少任务归属，无法打开对比。',
  'artifact-unknown': '成果记录不存在，无法打开对比。',
  'session-workspace-unavailable': '当前任务没有绑定工作区。',
  'xlsx-encrypted': '这个工作簿已加密，无法读取单元格；没有尝试破解。',
  'xlsx-not-ooxml': '这不是一个标准的 .xlsx 工作簿。',
  'xlsx-unreadable': '工作簿结构读不出来，无法对比。',
  'xlsx-too-large': '工作簿超出审查上限，无法在本次打开。',
  'xlsx-no-sheets': '工作簿里没有可读取的工作表。',
  'excel-diff-request-failed': '本机审查服务没有返回结果，请重试。',
  'excel-diff-confirm-failed': '确认写回没有完成；原文件保持原样。',
}

export function excelDiffRefusalText(code: string): string {
  return REFUSAL_TEXT[code] ?? '操作没有完成，请重新打开对比后再试。'
}
