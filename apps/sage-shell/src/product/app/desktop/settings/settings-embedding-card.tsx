import { useState, type ReactNode } from 'react'
import { createDesktopKnowledgeBase, type DesktopRuntimeCapabilities } from '../client/client.js'
import { Switch } from '../ui/field-controls.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'

type EmbeddingInit = NonNullable<Extract<DesktopRuntimeCapabilities, { readonly state: 'read' }>['embeddingConfig']>

export function EmbeddingConfigCard({ initialConfig }: {
  readonly initialConfig?: EmbeddingInit | undefined
}): ReactNode {
  const copy = useDesktopCopy()
  const [enabled, setEnabled] = useState(initialConfig?.enabled ?? false)
  const [baseUrl, setBaseUrl] = useState(initialConfig?.baseUrl ?? '')
  const [model, setModel] = useState(initialConfig?.model ?? 'text-embedding-3-small')
  const [apiKey, setApiKey] = useState('')
  const [hasApiKey, setHasApiKey] = useState(initialConfig?.hasApiKey ?? false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    const outcome = await createDesktopKnowledgeBase({
      kind: 'embedding-config-update',
      enabled,
      baseUrl: baseUrl.trim(),
      model: model.trim() || 'text-embedding-3-small',
      ...(apiKey.trim() === '' ? {} : { apiKey: apiKey.trim() }),
    })
    setBusy(false)
    if (outcome.ok) {
      if (apiKey.trim() !== '') setHasApiKey(true)
      setApiKey('')
      setNotice(copy.settings.embeddingSavedNote)
      return
    }
    setNotice(explainRefusal('保存 Embedding 配置未成功', outcome.code ?? 'knowledge-store-unavailable'))
  }

  return <section className="settings-models-credential" aria-label={copy.settings.embeddingTitle}>
    <div className="models-section-head">
      <h3>{copy.settings.embeddingTitle}</h3>
      <span role="status" className="settings-observed-note">
        {hasApiKey ? '密钥已配置（密文保存）' : '未配置密钥'}
      </span>
    </div>
    <p>{copy.settings.embeddingSubtitle}</p>
    <Switch
      label={copy.settings.embeddingEnableLabel}
      checked={enabled}
      disabled={busy}
      onChange={(next) => { setEnabled(next) }}
    />
    <div className="models-cred-inline">
      <input
        type="url"
        aria-label="Embedding 接口地址"
        placeholder="https://api.openai.com/v1"
        value={baseUrl}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setBaseUrl(e.currentTarget.value)}
      />
      <input
        type="text"
        aria-label="Embedding 模型名"
        placeholder="text-embedding-3-small"
        value={model}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setModel(e.currentTarget.value)}
      />
      <input
        type="password"
        aria-label="Embedding API Key"
        placeholder={hasApiKey ? '留空保留已存密钥' : '可选 API Key'}
        value={apiKey}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setApiKey(e.currentTarget.value)}
      />
      <button
        type="button"
        className="primary-button"
        aria-label="保存向量配置"
        disabled={busy}
        onClick={() => { void save() }}
      >
        {busy ? copy.common.saving : copy.common.save}
      </button>
    </div>
    {notice !== null ? <p role="status" className="settings-observed-note">{notice}</p> : null}
  </section>
}
