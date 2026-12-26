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
    light: { canvas: '#ffffff', sidebar: '#f4f6f9', ink: '#0f151c', muted: '#424e5c', 'canvas-tertiary': '#5a6675', success: '#1f6f50', warning: '#8d520e', primary: '#396397', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#e5ebf3', link: '#0f151c', 'field-border': '#0f151c' },
    dark: { canvas: '#0f151c', sidebar: '#151d26', ink: '#f0f4f8', muted: '#b4c0ce', 'canvas-tertiary': '#98a6b8', success: '#5bb98c', warning: '#e0a458', primary: '#7aa3d9', 'primary-text': '#0f151c', unread: '#f25f71', 'unread-text': '#0f151c', attachment: '#2b3849', link: '#f0f4f8', 'field-border': '#f0f4f8' },
  },
  'sharp-electric': {
    light: { canvas: '#ffffff', sidebar: '#f4f3fa', ink: '#0b0a14', muted: '#423f54', 'canvas-tertiary': '#5c5870', success: '#1f6f50', warning: '#8d520e', primary: '#5b3df5', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#e2dff3', link: '#0b0a14', 'field-border': '#0b0a14' },
    dark: { canvas: '#0b0a14', sidebar: '#121021', ink: '#f2f0ff', muted: '#bdb8db', 'canvas-tertiary': '#9c96be', success: '#5bb98c', warning: '#e0a458', primary: '#a190ff', 'primary-text': '#0b0a14', unread: '#f25f71', 'unread-text': '#0b0a14', attachment: '#2a2548', link: '#f2f0ff', 'field-border': '#f2f0ff' },
  },
  'fashion-editorial': {
    light: { canvas: '#fcfbf8', sidebar: '#f3f0ea', ink: '#1c1917', muted: '#57524b', 'canvas-tertiary': '#6b655d', success: '#1f7a54', warning: '#8a5214', primary: '#1c1917', 'primary-text': '#fcfbf8', unread: '#b85a3a', 'unread-text': '#ffffff', attachment: '#efece5', link: '#1c1917', 'field-border': '#b85a3a' },
    dark: { canvas: '#12110f', sidebar: '#0b0a09', ink: '#f2ede6', muted: '#b8b1a6', 'canvas-tertiary': '#9c9589', success: '#66c298', warning: '#e5a95c', primary: '#f2ede6', 'primary-text': '#141210', unread: '#e07a57', 'unread-text': '#141210', attachment: '#1f1c18', link: '#f2ede6', 'field-border': '#e07a57' },
  },
  'comfortable-legible': {
    light: { canvas: '#ffffff', sidebar: '#f2f6f6', ink: '#0c1416', muted: '#3a4a4e', 'canvas-tertiary': '#516367', success: '#1f6f50', warning: '#8d520e', primary: '#0f5e6b', 'primary-text': '#ffffff', unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#dfeaec', link: '#0c1416', 'field-border': '#0c1416' },
    dark: { canvas: '#0c1416', sidebar: '#121c1f', ink: '#eef4f5', muted: '#b5c6c9', 'canvas-tertiary': '#9ab0b4', success: '#5bb98c', warning: '#e0a458', primary: '#58b4c4', 'primary-text': '#0c1416', unread: '#f25f71', 'unread-text': '#0c1416', attachment: '#283d43', link: '#eef4f5', 'field-border': '#eef4f5' },
  },
  'minimal-focus': {
    light: { canvas: '#ffffff', sidebar: '#f6f6f6', ink: '#0a0a0a', muted: '#474747', 'canvas-tertiary': '#616161', success: '#246e4f', warning: '#8d520e', primary: '#111111', 'primary-text': '#ffffff', unread: '#b53508', 'unread-text': '#ffffff', attachment: '#e5e5e5', link: '#0a0a0a', 'field-border': '#0a0a0a' },
    dark: { canvas: '#0a0a0a', sidebar: '#121212', ink: '#f5f5f5', muted: '#b8b8b8', 'canvas-tertiary': '#9b9b9b', success: '#5bb98c', warning: '#e0a458', primary: '#f5f5f5', 'primary-text': '#0a0a0a', unread: '#ff8a5c', 'unread-text': '#0a0a0a', attachment: '#2c2c2c', link: '#f5f5f5', 'field-border': '#f5f5f5' },
  },
}
