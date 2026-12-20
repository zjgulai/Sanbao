/** T-W3-04 + Stitch 55b: Craft 2.7 styles for the isolated cell-diff review.
 *
 * Zero box-in-box: one page, one hairline table, flat red-line rows. Spacing is the 4px grid;
 * every number is `tabular-nums`; disabled controls use solid theme tokens (no opacity).
 */
export const SAGE_EXCEL_DIFF_CSS = `
.sage-desktop.excel-diff-window { min-height: 100vh; display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto; background: var(--sage-canvas); color: var(--sage-ink); }
.sage-desktop .excel-diff-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 20px 24px 16px; border-bottom: 1px solid var(--sage-border); }
.sage-desktop .excel-diff-header h1 { font-size: var(--sage-fs-page); font-weight: 600; line-height: 28px; }
.sage-desktop .excel-diff-file { margin-top: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .excel-diff-meta { margin-top: 4px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-desktop .excel-diff-sha-badge { display: inline-flex; align-items: center; padding: 2px 8px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; }
.sage-desktop .excel-diff-header-actions { display: inline-flex; align-items: center; gap: 12px; flex-shrink: 0; flex-wrap: wrap; }
.sage-desktop .excel-diff-count { font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-desktop .excel-diff-redlines { display: grid; gap: 0; padding: 0 24px; border-bottom: 1px solid var(--sage-border); }
.sage-desktop .excel-diff-redline-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 0 6px; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .excel-diff-redline { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: baseline; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); }
.sage-desktop .excel-diff-redline:last-child { border-bottom: 0; }
.sage-desktop .excel-diff-redline-label { color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .excel-diff-redline-value { color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-desktop .excel-diff-redline-state { font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; }
.sage-desktop .excel-diff-redline[data-state="ok"] .excel-diff-redline-state { color: var(--sage-success); }
.sage-desktop .excel-diff-redline[data-state="warn"] .excel-diff-redline-state { color: var(--sage-warning); }
.sage-desktop .excel-diff-redline[data-state="danger"] .excel-diff-redline-state { color: var(--sage-danger); }
.sage-desktop .excel-diff-redline[data-state="not-evaluated"] .excel-diff-redline-state { color: var(--sage-faint); }
.sage-desktop .excel-diff-empty-redline { padding: 8px 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .excel-diff-body { min-height: 0; overflow: auto; padding: 0 24px 16px; }
.sage-desktop .excel-diff-table { width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); font-variant-numeric: tabular-nums; }
.sage-desktop .excel-diff-table th { position: sticky; top: 0; z-index: 1; padding: 12px 8px 8px; background: var(--sage-canvas); border-bottom: 1px solid var(--sage-border); text-align: start; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-faint); white-space: nowrap; }
.sage-desktop .excel-diff-table th.excel-diff-num-col { text-align: end; }
.sage-desktop .excel-diff-table td { padding: 8px; border-bottom: 1px solid var(--sage-divider-hairline); vertical-align: top; }
.sage-desktop .excel-diff-table tbody tr:last-child td { border-bottom: 0; }
.sage-desktop .excel-diff-cell-ref { font-weight: 600; color: var(--sage-ink); white-space: nowrap; }
.sage-desktop .excel-diff-field { color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .excel-diff-value { color: var(--sage-ink); overflow-wrap: anywhere; max-width: 280px; text-align: start; font-variant-numeric: tabular-nums; }
.sage-desktop .excel-diff-value.is-empty { color: var(--sage-faint); text-align: start; }
.sage-desktop .excel-diff-cell-old { background: var(--sage-danger-soft); background: color-mix(in oklab, var(--sage-danger) 10%, var(--sage-surface)); border-left: 2px solid var(--sage-danger); color: var(--sage-ink); }
.sage-desktop .excel-diff-cell-new { background: var(--sage-success-soft); background: color-mix(in oklab, var(--sage-success) 10%, var(--sage-surface)); border-left: 2px solid var(--sage-success); color: var(--sage-ink); }
.sage-desktop .excel-diff-delta { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; color: var(--sage-muted); }
.sage-desktop .excel-diff-delta[data-delta-dir="up"] { color: var(--sage-success); }
.sage-desktop .excel-diff-delta[data-delta-dir="down"] { color: var(--sage-danger); }
.sage-desktop .excel-diff-formula-inline { color: var(--sage-faint); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-xs); overflow-wrap: anywhere; }
.sage-desktop .excel-diff-kind { font-size: var(--sage-fs-xs); white-space: nowrap; }
.sage-desktop .excel-diff-kind[data-kind="added"] { color: var(--sage-success); }
.sage-desktop .excel-diff-kind[data-kind="removed"] { color: var(--sage-danger); }
.sage-desktop .excel-diff-kind[data-kind="value-changed"] { color: var(--sage-warning); }
.sage-desktop .excel-diff-kind[data-kind="formula-changed"] { color: var(--sage-brand); }
.sage-desktop .excel-diff-kind[data-kind="value-and-formula-changed"] { color: var(--sage-warning); }
.sage-desktop .excel-diff-footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 24px; border-top: 1px solid var(--sage-border); background: var(--sage-surface); }
.sage-desktop .excel-diff-footer p { font-size: var(--sage-fs-sm); color: var(--sage-muted); max-width: 60ch; }
.sage-desktop .excel-diff-footer-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 12px; flex-shrink: 0; margin-left: auto; }
.sage-desktop .excel-diff-confirm { min-height: 36px; padding: 0 16px; border-radius: var(--sage-radius); background: var(--sage-action); color: var(--sage-action-text); font-weight: 600; white-space: nowrap; }
.sage-desktop .excel-diff-confirm:hover:not(:disabled) { background: var(--sage-action-hover); }
.sage-desktop .excel-diff-confirm:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .excel-diff-note { padding: 8px 24px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .excel-diff-note[data-tone="danger"] { color: var(--sage-danger); }
.sage-desktop .excel-diff-note[data-tone="success"] { color: var(--sage-success); }
.sage-desktop .excel-diff-loading { padding: 24px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
@media (max-width: 800px) {
  .sage-desktop .excel-diff-header { flex-direction: column; padding: 16px; }
  .sage-desktop .excel-diff-redlines, .sage-desktop .excel-diff-body { padding-inline: 16px; }
  .sage-desktop .excel-diff-footer { flex-direction: column; align-items: stretch; padding: 16px; }
  .sage-desktop .excel-diff-footer-actions { width: 100%; justify-content: flex-end; }
  .sage-desktop .excel-diff-confirm { width: auto; }
}
`
