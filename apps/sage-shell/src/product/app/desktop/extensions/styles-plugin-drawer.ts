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
@media (max-width: 1024px) { .sage-desktop .plugin-drawer { width: min(400px, calc(100% - 48px)); } }
`
