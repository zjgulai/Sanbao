import type { SageResolvedTheme, SageStyleName } from './theme-tokens.js'

// ADR-0618: only approved paints from matrix 731:2. ADR-0653 (2026-12-12): the fashion-editorial
// light row now follows Stitch SageOS 2.7 `sage_desktop_2.7_design.md` (success #246e4f,
// warning #8d520e, canvas-tertiary #656058); the other rows still come from the Figma matrix.
// Local paints keep local names; the matrix chip is not a global raised surface.
export const SAGE_APPROVED_PAINT_ROLES = [
  'canvas', 'sidebar', 'ink', 'muted', 'canvas-tertiary', 'success', 'warning',
  'primary', 'primary-text', 'unread', 'unread-text', 'attachment', 'link', 'field-border',
] as const
export type SageApprovedPaints = Readonly<Record<(typeof SAGE_APPROVED_PAINT_ROLES)[number], string>>
type MatrixStyle = Exclude<SageStyleName, 'dark'>

export const SAGE_APPROVED_PAINTS: Readonly<Record<MatrixStyle, Readonly<Record<SageResolvedTheme, SageApprovedPaints>>>> = {
  sage: {
    light: { canvas: '#ffffff', sidebar: '#f6f8fc', ink: '#16283c', muted: '#526578', 'canvas-tertiary': '#63758a', success: '#2e7d5b', warning: '#9a5b13', primary: '#396397', 'primary-text': '#ffffff', unread: '#396397', 'unread-text': '#ffffff', attachment: '#edf2f8', link: '#396397', 'field-border': '#396397' },
    dark: { canvas: '#0f151c', sidebar: '#141b24', ink: '#e6edf5', muted: '#a7b4c2', 'canvas-tertiary': '#8593a3', success: '#5bb98c', warning: '#e0a458', primary: '#4a76ad', 'primary-text': '#ffffff', unread: '#396397', 'unread-text': '#ffffff', attachment: '#1d2631', link: '#8fb0d6', 'field-border': '#4a76ad' },
  },
  'sharp-electric': {
    light: { canvas: '#ffffff', sidebar: '#f6f5ff', ink: '#14122b', muted: '#4a4766', 'canvas-tertiary': '#625e7a', success: '#2e7d5b', warning: '#9a5b13', primary: '#5b3df5', 'primary-text': '#ffffff', unread: '#c6f432', 'unread-text': '#111111', attachment: '#eeecfb', link: '#5b3df5', 'field-border': '#5b3df5' },
    dark: { canvas: '#0b0a14', sidebar: '#121022', ink: '#eeedfa', muted: '#b4b0d0', 'canvas-tertiary': '#8e8aa8', success: '#5bb98c', warning: '#e0a458', primary: '#6a4df7', 'primary-text': '#ffffff', unread: '#c6f432', 'unread-text': '#111111', attachment: '#1c1931', link: '#b3a6ff', 'field-border': '#6a4df7' },
  },
  'fashion-editorial': {
    light: { canvas: '#fbfaf7', sidebar: '#f3f0ea', ink: '#111111', muted: '#4f4a43', 'canvas-tertiary': '#656058', success: '#246e4f', warning: '#8d520e', primary: '#111111', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#ece8e0', link: '#111111', 'field-border': '#111111' },
    dark: { canvas: '#0e0d0c', sidebar: '#161412', ink: '#f3f0ea', muted: '#bdb6aa', 'canvas-tertiary': '#8f8a82', success: '#5bb98c', warning: '#e0a458', primary: '#f3f0ea', 'primary-text': '#111111', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#211e1b', link: '#f3f0ea', 'field-border': '#f3f0ea' },
  },
  'comfortable-legible': {
    light: { canvas: '#ffffff', sidebar: '#f7f6f2', ink: '#14201e', muted: '#3e4a48', 'canvas-tertiary': '#4e5f5c', success: '#2e7d5b', warning: '#9a5b13', primary: '#0f5e6b', 'primary-text': '#ffffff', unread: '#0f5e6b', 'unread-text': '#ffffff', attachment: '#efeee8', link: '#0f5e6b', 'field-border': '#0f5e6b' },
    dark: { canvas: '#0c1416', sidebar: '#111c1e', ink: '#eaf1f0', muted: '#b7c6c4', 'canvas-tertiary': '#97a9a7', success: '#5bb98c', warning: '#e0a458', primary: '#2a7f8d', 'primary-text': '#ffffff', unread: '#8fd3dd', 'unread-text': '#0c1416', attachment: '#19272a', link: '#8fd3dd', 'field-border': '#2a7f8d' },
  },
  'minimal-focus': {
    light: { canvas: '#ffffff', sidebar: '#fafafa', ink: '#0a0a0a', muted: '#525252', 'canvas-tertiary': '#6b6b6b', success: '#2e7d5b', warning: '#9a5b13', primary: '#111111', 'primary-text': '#ffffff', unread: '#ff5b1f', 'unread-text': '#111111', attachment: '#f2f2f2', link: '#111111', 'field-border': '#111111' },
    dark: { canvas: '#0a0a0a', sidebar: '#111111', ink: '#ededed', muted: '#a3a3a3', 'canvas-tertiary': '#8a8a8a', success: '#5bb98c', warning: '#e0a458', primary: '#ededed', 'primary-text': '#0a0a0a', unread: '#ff5b1f', 'unread-text': '#111111', attachment: '#1a1a1a', link: '#ededed', 'field-border': '#ededed' },
  },
}
