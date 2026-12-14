/** S2 (Figma 备注帧 24/25): sidebar workspace-tree and matter-row interaction styles —
 *  workspace 「…」menu + rename/remove dialog, matter context menu, hover time/archive
 *  reveal, unread accent and the 置顶 section. Split from styles.ts at the 800-line gate. */
export const SAGE_DESKTOP_SIDEBAR_CSS: string = `
/* Frame 03 workspace tree: workspace header rows carry the folder mark, matter rows share the
   same text column; groups collapse to TREE_GROUP_VISIBLE rows behind 展开显示 · 另 N 个. */
.sage-desktop .sidebar-tree-workspace-row { display: flex; align-items: center; gap: 4px; position: relative; margin-bottom: 4px; }
.sage-desktop .sidebar-tree-workspace { min-height: 30px; flex: 1; min-width: 0; padding: 0 12px; display: flex; align-items: center; gap: 8px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .sidebar-tree-workspace svg { color: var(--sage-muted); flex-shrink: 0; }
.sage-desktop .sidebar-tree-ws-glyph { display: inline-flex; flex-shrink: 0; }
.sage-desktop .sidebar-tree-ws-glyph[data-tone="success"] svg { color: var(--sage-success); }
.sage-desktop .sidebar-tree-ws-glyph[data-tone="brand"] svg { color: var(--sage-brand); }
.sage-desktop .sidebar-tree-ws-glyph[data-tone="warning"] svg { color: var(--sage-warning); }
.sage-desktop .sidebar-tree-workspace:hover:not(:disabled) { background: var(--sage-bubble); }
.sage-desktop .sidebar-tree-workspace > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .sidebar-tree-workspace-menu-btn:hover { background: var(--sage-bubble); color: var(--sage-ink); }
.sage-desktop .sidebar-tree-ws-menu { position: absolute; top: 32px; right: 2px; bottom: auto; left: auto; z-index: 30; min-width: 148px; }
.sage-desktop .sidebar-ws-dialog { width: 320px; }
.sage-desktop .sidebar-ws-dialog h2 { margin: 0 0 12px; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .sidebar-ws-field { display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .sidebar-ws-field input { min-height: 32px; padding: 0 12px; border: 1px solid var(--sage-divider); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sidebar-ws-note { margin: 12px 0 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.sage-desktop .sidebar-ws-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.sage-desktop .sidebar-ws-actions .primary-button[data-danger="true"] { background: var(--sage-danger); color: var(--sage-surface); }
.sage-desktop .sidebar-ws-actions .primary-button[data-danger="true"]:hover:not(:disabled) { filter: brightness(0.92); }
.sage-desktop .sidebar-tree-matter { min-height: 30px; width: 100%; padding: 0 12px 0 20px; display: flex; align-items: center; gap: 8px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); font-weight: 400; color: var(--sage-muted); margin-bottom: 4px; }
.sage-desktop .sidebar-tree-matter:hover:not(:disabled) { background: var(--sage-bubble); color: var(--sage-ink); }
.sage-desktop .sidebar-tree-matter:disabled { background: var(--sage-raised); border-color: var(--sage-border-tertiary); color: var(--sage-faint); cursor: not-allowed; }
/* S2-6: the derived unread fact reads as a leading accent bar — the partition dot keeps its
   own meaning (in-progress), so the two never collapse into one signal. */
.sage-desktop .sidebar-tree-matter[data-unread="true"] { box-shadow: inset 2px 0 0 var(--sage-brand); }
.sage-desktop .sidebar-tree-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--sage-quaternary); flex-shrink: 0; }
.sage-desktop .sidebar-tree-dot.live { background: var(--sage-brand); }
.sage-desktop .sidebar-tree-matter-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* S2-6 hover swap: the status dot yields to the real updatedAt stamp plus the archive
   affordance; both stay out of the resting row so the tree keeps its quiet density. */
.sage-desktop .sidebar-tree-time, .sage-desktop .sidebar-tree-archive { display: none; }
.sage-desktop .sidebar-tree-time { flex-shrink: 0; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .sidebar-tree-ws-tag { flex-shrink: 0; max-width: 88px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .sidebar-tree-archive { flex-shrink: 0; align-items: center; color: var(--sage-muted); border-radius: 6px; padding: 4px; }
.sage-desktop .sidebar-tree-matter:hover:not(:disabled) .sidebar-tree-dot { visibility: hidden; }
.sage-desktop .sidebar-tree-matter:hover:not(:disabled) .sidebar-tree-time,
.sage-desktop .sidebar-tree-matter:hover:not(:disabled) .sidebar-tree-archive { display: inline-flex; }
.sage-desktop .sidebar-tree-archive:hover { color: var(--sage-ink); background: var(--sage-overlay); }
.sage-desktop .sidebar-tree-more { min-height: 30px; width: 100%; padding: 0 12px 0 32px; display: flex; align-items: center; border-radius: 6px; text-align: left; font-size: var(--sage-fs-sm); color: var(--sage-faint); margin-bottom: 4px; }
.sage-desktop .sidebar-tree-more:hover { background: var(--sage-bubble); color: var(--sage-ink); }
/* S2-7 task context menu: fixed at the pointer — top/left come from inline style, so the
   small-menu's own bottom/left anchors must be neutralized or the box stretches. */
.sage-desktop .sidebar-tree-matter-menu { position: fixed; top: auto; right: auto; bottom: auto; left: auto; z-index: 50; min-width: 188px; max-width: calc(100vw - 24px); }
.sage-desktop .sidebar-tree-move { position: relative; }
.sage-desktop .sidebar-tree-move-list { margin: 4px 0 4px 16px; padding-left: 8px; border-left: 1px solid var(--sage-divider); display: flex; flex-direction: column; }
.sage-desktop .sidebar-ws-ground { display: flex; gap: 16px; margin-top: 12px; }
.sage-desktop .sidebar-ws-ground label { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .sidebar-attention { margin: 8px 0; padding: 8px; border-radius: 10px; background: var(--sage-bubble); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .sidebar-attention-header { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 4px; border-radius: 6px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .sidebar-attention-title { display: inline-flex; align-items: center; gap: 8px; }
.sage-desktop .sidebar-attention-list { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .sidebar-attention-item { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%; padding: 4px 8px; border-radius: 6px; text-align: left; }
.sage-desktop .sidebar-attention-item:hover { background: var(--sage-surface); }
.sage-desktop .sidebar-attention-matter { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.sage-desktop .sidebar-attention-note { font-size: var(--sage-fs-xs); color: var(--sage-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.sage-desktop .sidebar-attention-badge { flex-shrink: 0; font-size: var(--sage-fs-xs); line-height: 16px; padding: 4px 8px; border-radius: 6px; font-weight: 500; background: var(--sage-surface); color: var(--sage-muted); border: 1px solid var(--sage-divider); }
.sage-desktop .sidebar-attention-badge[data-attention-kind="approval"] { color: var(--sage-warning); }
.sage-desktop .sidebar-attention-badge[data-attention-kind="clarification"] { color: var(--sage-brand); }
.sage-desktop .sidebar-attention-badge[data-attention-kind="failed"] { color: var(--sage-danger); }
`
