/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MarkdownText } from '../../src/product/app/markdown.js'

const cleanups: Array<() => void> = []

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

function mountMarkdown(text: string, onOpenExternal?: (url: string) => void): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(MarkdownText, {
      text,
      ...(onOpenExternal === undefined ? {} : { onOpenExternal }),
    }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('CUX-03 MarkdownText code language header, citations & stream tolerance', () => {
  it('renders lowercase language label in .md-code-header for labeled code fences and omits it when unlabeled', () => {
    const withLang = mountMarkdown('```python\nprint("sage")\n```')
    expect(withLang.querySelector('.md-code-header .md-code-lang')?.textContent).toBe('python')
    expect(withLang.querySelector('button[aria-label="复制代码"]')).not.toBeNull()

    const plain = mountMarkdown('```\nplain line\n```')
    expect(plain.querySelector('.md-code-header .md-code-lang')).toBeNull()
    expect(plain.querySelector('button[aria-label="复制代码"]')).not.toBeNull()
  })

  it('renders linear SVG icon inside CiteStrip chips and preserves table scroll wrapper', () => {
    const opened: string[] = []
    const container = mountMarkdown(
      '根据 [亚马逊公告](https://example.com/notice) 统计如下：\n\n| 站点 | 毛利率 |\n| - | - |\n| 美国站 | 28.4% |',
      (url) => { opened.push(url) },
    )
    const chip = container.querySelector<HTMLButtonElement>('.md-cite-chip')
    expect(chip).not.toBeNull()
    expect(chip?.querySelector('svg')).not.toBeNull()
    expect(chip?.textContent).toContain('[1] 亚马逊公告')
    act(() => { chip!.click() })
    expect(opened).toEqual(['https://example.com/notice'])
    expect(container.querySelector('.md-table-wrap table')).not.toBeNull()
  })

  it('tolerates incomplete streaming markdown fragments without crashing', () => {
    const partial = mountMarkdown('## 标题\n正在输出 **粗体未闭合\n\n```typescript\nconst a = 1')
    expect(partial.querySelector('h2')?.textContent).toBe('标题')
    expect(partial.querySelector('.md-code-lang')?.textContent).toBe('typescript')
    expect(partial.querySelector('pre code')?.textContent).toContain('const a = 1')
  })
})
