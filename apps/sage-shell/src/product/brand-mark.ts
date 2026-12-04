/** The Sage ribbon mark as plain path data — the one home of the brand geometry.
 *
 *  Two renderers draw it: the React icons (`app/desktop/ui/icons.tsx`) and the main-owned boot
 *  document (`main/shell/desktop-document.ts`), which paints before any bundle code runs and so cannot
 *  use a component. Both read these strings; neither keeps its own copy. */
export const SAGE_MARK_TRANSFORM = 'translate(2 10) scale(.771 .72)'

export const SAGE_MARK_PATHS: readonly { readonly part: 'body' | 'upper' | 'fold' | 'lower' | 'star', readonly d: string }[] = Object.freeze([
  { part: 'body', d: 'M101 27C72 32 38 49 18 72C3 89 3 108 20 121C35 133 58 141 79 147C54 157 28 164 12 176C-7 189-3 209 16 217C39 227 85 213 117 194C142 179 151 160 139 143C128 126 104 112 63 95C85 85 111 76 125 61C143 42 132 22 101 27Z' },
  { part: 'upper', d: 'M101 27C87 29 76 33 65 39C43 52 34 69 43 82C47 88 54 92 63 95C85 85 111 76 125 61C143 42 132 22 101 27Z' },
  { part: 'fold', d: 'M63 95C84 103 107 112 117 120C124 133 106 145 79 147C85 136 57 109 63 95Z' },
  { part: 'lower', d: 'M79 147C105 153 120 165 112 183C104 201 76 212 45 219C33 222 23 220 16 217C-3 209-7 189 12 176C28 164 54 157 79 147Z' },
  { part: 'star', d: 'M144 0C148 15 150 18 165 22C150 26 148 29 144 44C140 29 138 26 123 22C138 18 140 15 144 0Z' },
])
