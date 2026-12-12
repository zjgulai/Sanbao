/**
 * MKB-03: Dedicated styles for `McpFormV2` (kept <= 220 lines, strictly on DESIGN.md scale,
 * using existing `--sage-*` semantic variables and zero shadows on ordinary cards).
 */
export const SAGE_DESKTOP_MCP_CSS: string = `
.sage-desktop .sg-mcp-v2 { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .sg-mcp-v2 > .sg-segmented { align-self: flex-start; border-radius: 999px; }
.sage-desktop .sg-mcp-v2 > .sg-segmented .sg-segmented-item { border-radius: 999px; padding: 0 16px; }
.sage-desktop .sg-mcp-v2 > .sg-mcp-v2 { max-height: 36dvh; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; }
/* T-W1-01: the 工作流 page shell (A01). It reuses PageHeader and .empty-card, so the only rule
   it owns is the page column. */
.sage-desktop .workflows-pane { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.sage-desktop .sg-mcp-preset-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.sage-desktop .sg-mcp-preset-card { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); text-align: left; }
.sage-desktop .sg-mcp-preset-card.is-active { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.sage-desktop .sg-mcp-preset-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .sg-mcp-preset-desc { font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.sage-desktop .sg-mcp-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-brand-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .sg-mcp-banner-copy { min-width: 0; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-ink); }
.sage-desktop .sg-mcp-kv-list { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .sg-mcp-kv-row { display: grid; grid-template-columns: 160px 1fr auto; gap: 8px; align-items: center; }
.sage-desktop .sg-mcp-cred-badge { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); color: var(--sage-success); font-size: var(--sage-fs-xs); font-weight: 500; white-space: nowrap; }
.sage-desktop .sg-mcp-advanced { padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .sg-mcp-advanced summary { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); cursor: pointer; }
.sage-desktop .sg-mcp-probe-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .sg-mcp-probe-card[data-ok="true"] { border-color: var(--sage-success); }
.sage-desktop .sg-mcp-probe-card[data-ok="false"] { border-color: var(--sage-danger); }
.sage-desktop .sg-mcp-probe-meta { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .sg-mcp-tool-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .sg-mcp-tool-chip { padding: 4px 8px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); color: var(--sage-ink); font-size: var(--sage-fs-xs); }
.sage-desktop .sg-mcp-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--sage-divider); }
.sage-desktop .sg-approval-tier-note { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
/* T-W2-02: the 400px full-height connector drawer — zero radius/shadow, 24px padding. */
.sage-desktop .connector-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 45; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding: 24px; background: var(--sage-surface); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; color: var(--sage-ink); }
.sage-desktop .connector-drawer-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .connector-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .connector-drawer-head > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .connector-drawer-body > section { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .connector-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.sage-desktop .connector-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-desktop .connector-danger-zone { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 24px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
@media (max-width: 1024px) { .sage-desktop .connector-drawer { width: min(400px, calc(100% - 48px)); } }
/* T-W4-02-WIRE: the live Store section, its appeal form and the 55 library projection. */
.sage-desktop .sage-store-section { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .sage-store-appeal { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .store-deliverables-library { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .workflow-cadence { display: flex; flex-direction: column; gap: 12px; }
/* T-W7-03 (Stitch A16): the 400px extension-package drawer. Flat 1px segments, no nested cards,
   no shadow; the built-in uninstall control is a solid disabled block with opacity pinned to 1. */
.sage-desktop .plugin-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 45; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding: 24px; background: var(--sage-surface); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; color: var(--sage-ink); }
.sage-desktop .plugin-drawer-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .plugin-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-drawer-head > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .plugin-drawer-body > section { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.sage-desktop .plugin-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-desktop .plugin-drawer h3 { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plugin-uninstall-locked { align-self: flex-start; padding: 8px 14px; border: 0; border-radius: 8px; background: var(--sage-raised); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); font-weight: 500; opacity: 1; cursor: not-allowed; }
.sage-desktop .plugin-uninstall-impact { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; }
@media (max-width: 1024px) { .sage-desktop .plugin-drawer { width: min(400px, calc(100% - 48px)); } }
`
