/**
 * D9.8: Strip injected `<sage_*>` context blocks and truncated tag prefixes (e.g. `<s`, `<sage_c`)
 * from derived or folded session titles so fallback title truncation never leaks internal markers.
 */
export function sanitizeSessionTitle(raw: string): string {
  if (raw === '') return ''
  let working = raw
  working = working.replace(/\n?<sage_([a-z0-9_]+)(?:\s[^>]*)?>[\s\S]*?<\/sage_\1>/giu, '')
  working = working.replace(/\n?<sage_([a-z0-9_]+)(?:\s[^>]*)?>[\s\S]*$/giu, '')
  working = working.replace(/<\/?sage_[a-z0-9_]+(?:\s[^>]*)?>/giu, '')
  // Catch fallback title truncation inside `<sage_context_bar>` (e.g. `test <s`, `test <sage_c`).
  working = working.replace(/(?:^|\s)<(?:s|sa|sag|sage|sage_[a-z0-9_]*(?:\s[^>]*)?)$/iu, '')
  working = working.replace(/\n?【EffectiveContext(?![^】]*】)[\s\S]*$/u, '')
  working = working.replace(/\n?【EffectiveContext sha256:[a-f0-9]{12}[^】]*】\n?/giu, '')
  return working.replace(/\s+/gu, ' ').trim()
}
