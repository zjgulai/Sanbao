import type { DesktopIconName } from '../ui/icons.js'

// ADR-0491 D5 follow-up (2026-11-16): the saved icon/colour labels and their glyph/tone maps
// have one home. The workspace page rows and the sidebar workspace tree both read them; a
// workspace saved as 「星标 / 橙」 must look the same in both places.
export const WORKSPACE_ICON: Record<string, DesktopIconName> = { 方格: 'grid', 闪电: 'bolt', 星标: 'star' }
export const WORKSPACE_TONE: Record<string, 'success' | 'brand' | 'warning'> = { 绿: 'success', 蓝: 'brand', 橙: 'warning' }

export function workspaceGlyph(icon: string | undefined): DesktopIconName {
  return WORKSPACE_ICON[icon ?? ''] ?? 'folder'
}

export function workspaceTone(color: string | undefined): 'success' | 'brand' | 'warning' | undefined {
  return WORKSPACE_TONE[color ?? '']
}
