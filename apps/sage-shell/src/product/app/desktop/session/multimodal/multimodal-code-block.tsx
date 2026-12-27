import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

const LANGS: Readonly<Record<string, string>> = {
  excel: 'Excel 公式', formula: 'Excel 公式', liquid: 'Liquid', json: 'JSON', python: 'Python', py: 'Python',
  sql: 'SQL', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX', js: 'JavaScript', javascript: 'JavaScript',
  jsx: 'JSX', bash: 'Shell', sh: 'Shell', shell: 'Shell', zsh: 'Shell', yaml: 'YAML', yml: 'YAML',
  html: 'HTML', xml: 'XML', css: 'CSS', md: 'Markdown', markdown: 'Markdown', csv: 'CSV',
  text: '纯文本', txt: '纯文本', plaintext: '纯文本',
}

export function formatCodeLanguageLabel(lang: string | null): string | null {
  const k = (lang ?? '').trim().toLowerCase()
  return k ? (Object.hasOwn(LANGS, k) ? LANGS[k]! : k) : null
}

export function useCopyFeedback(timeoutMs = 1800): { readonly state: 'idle' | 'copied' | 'failed'; readonly copy: (text: string) => void } {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
  const flash = useCallback((next: 'copied' | 'failed') => {
    setState(next)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), timeoutMs)
  }, [timeoutMs])
  const copy = useCallback((text: string) => {
    const exec = (): boolean => {
      if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
      try {
        const el = document.createElement('textarea')
        el.value = text; el.setAttribute('readonly', ''); el.style.cssText = 'position:fixed;opacity:0'
        document.body.append(el); el.select()
        const ok = document.execCommand('copy'); el.remove()
        return ok
      } catch { return false }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      void navigator.clipboard.writeText(text).then(() => flash('copied'), () => flash(exec() ? 'copied' : 'failed'))
      return
    }
    flash(exec() ? 'copied' : 'failed')
  }, [flash])
  return { state, copy }
}

export function MultimodalCodeBlock({
  code, lang, children, copyAriaLabel = '复制代码', renderCopyButton, extraHeader, bodyOverride,
}: {
  readonly code: string; readonly lang?: string | null | undefined; readonly children?: ReactNode
  readonly copyAriaLabel?: string | undefined
  readonly renderCopyButton?: ((state: 'idle' | 'copied' | 'failed', onClick: () => void) => ReactNode) | undefined
  readonly extraHeader?: ReactNode; readonly bodyOverride?: ReactNode
}): ReactNode {
  const { state, copy } = useCopyFeedback(1800)
  const label = formatCodeLanguageLabel(lang ?? null)
  const lines = Math.max(1, code.split('\n').length)
  return (
    <div className="md-code-block mm-code-s3">
      <div className="md-code-header mm-code-header">
        {label && <span className="md-code-lang mm-code-lang">{label}</span>}
        {extraHeader}
        {renderCopyButton ? renderCopyButton(state, () => copy(code)) : (
          <button type="button" className="text-button md-copy-btn" aria-label={copyAriaLabel} title={state === 'copied' ? '已复制' : state === 'failed' ? '复制失败' : copyAriaLabel} data-copy-state={state} onClick={() => copy(code)}>
            {state === 'copied' ? '✓ 已复制' : state === 'failed' ? '复制失败' : '复制'}
          </button>
        )}
      </div>
      {bodyOverride ?? <div className="mm-code-body"><div className="mm-code-gutter" aria-hidden="true">{Array.from({ length: lines }, (_, i) => <span key={i}>{i + 1}</span>)}</div><pre>{children ?? <code>{code}</code>}</pre></div>}
    </div>
  )
}
