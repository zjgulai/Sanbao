/** SAGE-W4-04: the Downloads report sniff pill.
 *
 * One hairline line above the composer — never a card, never a second box inside it. The disabled
 * (importing) state is solid theme tokens instead of transparency, every readout is `tabular-nums`,
 * and the only motion is the token'd background/color transition.
 */
export const SAGE_DOWNLOADS_PILL_CSS = `
.sage-desktop .downloads-report-pill { display: inline-flex; align-items: center; gap: 8px; min-height: 30px; max-width: 100%; padding: 4px 6px 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); box-shadow: var(--sage-shadow); }
.sage-desktop .downloads-report-pill svg { flex: none; color: var(--sage-brand); }
.sage-desktop .downloads-report-pill[data-busy="true"] { background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .downloads-report-pill[data-busy="true"] svg { color: var(--sage-faint); }
.sage-desktop .downloads-report-pill:focus-within { border-color: var(--sage-focus); }
.sage-desktop .downloads-report-pill-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .downloads-report-pill-age { flex: none; font-size: var(--sage-fs-xs); color: var(--sage-faint); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-desktop .downloads-report-pill-import { flex: none; min-height: 24px; padding: 0 10px; border: 0; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; transition: background var(--sage-motion); }
.sage-desktop .downloads-report-pill-import:hover:not(:disabled) { background: var(--sage-brand-action-hover); }
.sage-desktop .downloads-report-pill-import:disabled { background: var(--sage-raised); color: var(--sage-faint); }
.sage-desktop .downloads-report-pill-note { flex: none; max-width: 22ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sage-desktop .downloads-report-pill-dismiss { flex: none; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--sage-muted); transition: background var(--sage-motion), color var(--sage-motion); }
.sage-desktop .downloads-report-pill-dismiss:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .downloads-report-pill-dismiss:disabled { background: var(--sage-raised); color: var(--sage-faint); }
@media (max-width: 620px) {
  .sage-desktop .downloads-report-pill { gap: 6px; padding-inline: 10px 4px; }
  .sage-desktop .downloads-report-pill-note { display: none; }
}
`
