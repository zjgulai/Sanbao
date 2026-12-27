/** SAGE-W4-03: Craft 2.7 styles for the Instant Clipper HUD capsule.
 *
 * One floating pill, no box-in-box: a 14px surface card, a single `--sage-raised` metric strip,
 * and one action. Disabled state is a solid ground plus faint ink (`--sage-raised` /
 * `--sage-faint`), never an opacity utility. Every font size is a `--sage-fs-*` token, every
 * corner is on the 6 / 10 / 14 / 999 scale, every number is `tabular-nums`.
 */
export const SAGE_MATTER_CLIPPER_CSS: string = `
.sage-desktop {
.matter-clipper-capsule { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.matter-clipper-head{align-items:baseline;gap:10px}
.matter-clipper-title { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.matter-clipper-state { font-size: var(--sage-fs-xs); color: var(--sage-muted); white-space: nowrap; }
.matter-clipper-capsule[data-archive-state="archiving"] .matter-clipper-state { color: var(--sage-brand); }
.matter-clipper-capsule[data-archive-state="archived"] .matter-clipper-state { color: var(--sage-success); }
.matter-clipper-capsule[data-archive-state="failed"] .matter-clipper-state { color: var(--sage-danger); }
.matter-clipper-empty{margin:0;line-height:1.5}
.matter-clipper-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 10px; border-radius: 10px; background: var(--sage-raised); }
.matter-clipper-metric { display: grid; gap: 6px; min-width: 0; }
.matter-clipper-metric-label{white-space:nowrap}
.matter-clipper-metric-value { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; line-height: 1.3; color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.matter-clipper-refusal { display: grid; gap: 6px; }
.matter-clipper-note { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-muted); line-height: 1.5; }
.matter-clipper-note[data-tone="danger"] { color: var(--sage-danger); }
.matter-clipper-skipped { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-faint); line-height: 1.5; font-variant-numeric: tabular-nums; }
.matter-clipper-code { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-faint); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.matter-clipper-footer { display: grid; gap: 6px; }
.matter-clipper-archive { min-height: 36px; padding: 0 14px; border: 0; border-radius: 6px; background: var(--sage-brand-action); color: var(--sage-action-text); font-size: var(--sage-fs-sm); font-weight: 600; text-align: center; }
.matter-clipper-archive:hover:not(:disabled) { background: var(--sage-brand-action-hover); }
.matter-clipper-archive:focus-visible { outline: 2px solid var(--sage-focus); outline-offset: 2px; }
.matter-clipper-archive:disabled { background: var(--sage-raised); color: var(--sage-faint); }
.matter-clipper-failure { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-danger); line-height: 1.5; }
}
@media (max-width: 460px) {
  .sage-desktop .matter-clipper-strip { grid-template-columns: minmax(0, 1fr); }
  .sage-desktop .matter-clipper-capsule { padding: 10px; }
}
`
