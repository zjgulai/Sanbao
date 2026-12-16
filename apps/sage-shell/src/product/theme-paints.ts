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
    light: { canvas: '#ffffff', sidebar: '#f4f6f9', ink: '#0f151c', muted: '#424e5c', 'canvas-tertiary': '#63758a', success: '#1f6f50', warning: '#8d520e', primary: '#396397', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#edf2f8', link: '#396397', 'field-border': '#396397' },
    dark: { canvas: '#0f151c', sidebar: '#141b24', ink: '#f0f4f8', muted: '#a7b4c2', 'canvas-tertiary': '#8593a3', success: '#5bb98c', warning: '#e0a458', primary: '#7aa3d9', 'primary-text': '#0f151c', unread: '#f25f71', 'unread-text': '#111111', attachment: '#1d2631', link: '#8fb0d6', 'field-border': '#4a76ad' },
  },
  'sharp-electric': {
    light: { canvas: '#ffffff', sidebar: '#f6f5ff', ink: '#0b0a14', muted: '#4a4766', 'canvas-tertiary': '#625e7a', success: '#2e7d5b', warning: '#9a5b13', primary: '#5b3df5', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#eeecfb', link: '#5b3df5', 'field-border': '#5b3df5' },
    dark: { canvas: '#0b0a14', sidebar: '#121022', ink: '#eeedfa', muted: '#b4b0d0', 'canvas-tertiary': '#8e8aa8', success: '#5bb98c', warning: '#e0a458', primary: '#a190ff', 'primary-text': '#0b0a14', unread: '#f25f71', 'unread-text': '#111111', attachment: '#1c1931', link: '#b3a6ff', 'field-border': '#6a4df7' },
  },
  'fashion-editorial': {
    light: { canvas: '#fbfaf7', sidebar: '#f3f0ea', ink: '#111111', muted: '#4f4a43', 'canvas-tertiary': '#656058', success: '#246e4f', warning: '#8d520e', primary: '#111111', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#ece8e0', link: '#111111', 'field-border': '#111111' },
    dark: { canvas: '#0e0d0c', sidebar: '#161412', ink: '#f3f0ea', muted: '#bdb6aa', 'canvas-tertiary': '#9c9589', success: '#5bb98c', warning: '#e0a458', primary: '#f3f0ea', 'primary-text': '#111111', unread: '#f25f71', 'unread-text': '#111111', attachment: '#2b2722', link: '#f3f0ea', 'field-border': '#f3f0ea' },
  },
  'comfortable-legible': {
    light: { canvas: '#ffffff', sidebar: '#f2f6f6', ink: '#0c1416', muted: '#3e4a48', 'canvas-tertiary': '#4e5f5c', success: '#2e7d5b', warning: '#9a5b13', primary: '#0f5e6b', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#efeee8', link: '#0f5e6b', 'field-border': '#0f5e6b' },
    dark: { canvas: '#0c1416', sidebar: '#111c1e', ink: '#eaf1f0', muted: '#b7c6c4', 'canvas-tertiary': '#97a9a7', success: '#5bb98c', warning: '#e0a458', primary: '#58b4c4', 'primary-text': '#0c1416', unread: '#f25f71', 'unread-text': '#111111', attachment: '#19272a', link: '#8fd3dd', 'field-border': '#2a7f8d' },
  },
  'minimal-focus': {
    light: { canvas: '#ffffff', sidebar: '#f6f6f6', ink: '#0a0a0a', muted: '#474747', 'canvas-tertiary': '#616161', success: '#246e4f', warning: '#8d520e', primary: '#111111', 'primary-text': '#ffffff', unread: '#b53508', 'unread-text': '#ffffff', attachment: '#e5e5e5', link: '#0a0a0a', 'field-border': '#0a0a0a' },
    dark: { canvas: '#0a0a0a', sidebar: '#121212', ink: '#f5f5f5', muted: '#b8b8b8', 'canvas-tertiary': '#9b9b9b', success: '#5bb98c', warning: '#e0a458', primary: '#f5f5f5', 'primary-text': '#0a0a0a', unread: '#ff8a5c', 'unread-text': '#0a0a0a', attachment: '#2c2c2c', link: '#f5f5f5', 'field-border': '#f5f5f5' },
  },
}
