import type { ReactNode } from 'react'

/** W4 (ADR-0509): the one label-wraps-control contract for the settings form family
 *  (MCP server, automation, expert wizard, matter wizard). The styling stays in the
 *  existing `.mcp-field` / `.new-matter-field` rules — this component only owns the
 *  structure so every form renders the same label → control nesting instead of
 *  hand-rolling it per file. `className` picks the visual variant; it is not a
 *  free-for-all hook. */
export function FormField({ label, variant = 'mcp', children }: {
  readonly label: string
  readonly variant?: 'mcp' | 'matter'
  readonly children: ReactNode
}): ReactNode {
  return <label className={variant === 'matter' ? 'new-matter-field' : 'mcp-field'}>{label}{children}</label>
}

