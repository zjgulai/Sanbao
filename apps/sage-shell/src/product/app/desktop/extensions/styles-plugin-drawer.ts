/** T-W7-03 (Stitch A16): the 400px extension-package drawer.
 *
 * Flat 1px segments, no nested cards and no shadow. Kept out of `styles-mcp.ts` so the
 * existing 220-line MCP sheet ceiling stays intact. The built-in uninstall control is a
 * solid disabled block with opacity pinned to 1.
 */
export const SAGE_DESKTOP_PLUGIN_DRAWER_CSS: string = `
.sage-desktop .plugin-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 45; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding: 24px; background: var(--sage-surface); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; color: var(--sage-ink); }
.sage-desktop .plugin-drawer-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .plugin-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-drawer-head > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .plugin-drawer-body > section { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.sage-desktop .plugin-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-desktop .plugin-drawer h3 { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plugin-uninstall-locked { align-self: flex-start; padding: 8px 14px; border: 0; border-radius: 10px; background: var(--sage-raised); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); font-weight: 500; opacity: 1; cursor: not-allowed; }
.sage-desktop .plugin-uninstall-impact { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; }
.sage-desktop .plugin-drawer-step { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .plugin-drawer-step-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .plugin-drawer-step-head strong { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plugin-drawer-step-head button { margin-left: auto; }
.sage-desktop .plugin-drawer-step-num { width: 20px; height: 20px; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-xs); font-weight: 600; display: inline-flex; align-items: center; justify-content: center; flex: none; font-variant-numeric: tabular-nums; }
.sage-desktop .plugin-drawer-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
@media (max-width: 1024px) { .sage-desktop .plugin-drawer { width: min(400px, calc(100% - 48px)); } }
`
