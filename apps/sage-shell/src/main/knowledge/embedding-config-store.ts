import { closeSync, constants, existsSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { SealedCredentialStore } from '../authority/sealed-credential-store.js'
import { isAllowedEmbeddingBaseUrl } from './embedding-client.js'

const { O_NOFOLLOW, O_RDONLY } = constants
export const EMBEDDING_CONFIG_SCHEMA = 'sage.embedding-config.v1'
export const EMBEDDING_API_KEY_SECRET_NAME = 'SAGE_EMBEDDING_API_KEY'
const MAX_CONFIG_BYTES = 16_384
const DEFAULT_MODEL = 'text-embedding-3-small'

export interface PersistedEmbeddingConfig {
  readonly enabled: boolean
  readonly baseUrl: string
  readonly model: string
  readonly updatedAt: string
}

export interface EmbeddingConfigView {
  readonly enabled: boolean
  readonly baseUrl: string
  readonly model: string
  readonly hasApiKey: boolean
  readonly updatedAt: string
}

export interface EmbeddingConfigPatch {
  readonly enabled?: boolean
  readonly baseUrl?: string
  readonly model?: string
  readonly apiKey?: string
  readonly clearApiKey?: boolean
}

let activeEmbeddingContext: { readonly sageRoot: string; readonly sealedStore?: SealedCredentialStore | null } | null = null

export function setActiveEmbeddingContext(context: {
  readonly sageRoot: string
  readonly sealedStore?: SealedCredentialStore | null
} | null): void {
  activeEmbeddingContext = context
}

export function getActiveEmbeddingContext(): { readonly sageRoot: string; readonly sealedStore?: SealedCredentialStore | null } | null {
  return activeEmbeddingContext
}

export function embeddingConfigFilePath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.preferencesEmbeddingConfig)
}

function readBoundedRegularJson(filePath: string): Record<string, unknown> | null {
  let st
  try {
    st = lstatSync(filePath)
  } catch {
    return null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_CONFIG_BYTES) return null
  try {
    const fd = openSync(filePath, O_RDONLY | O_NOFOLLOW)
    try {
      const parsed: unknown = JSON.parse(readFileSync(fd, 'utf8'))
      return isRecord(parsed) ? parsed : null
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

export function readEmbeddingConfig(sageRoot: string): PersistedEmbeddingConfig {
  const fallback: PersistedEmbeddingConfig = {
    enabled: false,
    baseUrl: '',
    model: DEFAULT_MODEL,
    updatedAt: '1970-01-01T00:00:00.000Z',
  }
  const filePath = embeddingConfigFilePath(sageRoot)
  if (!existsSync(filePath)) return fallback
  const parsed = readBoundedRegularJson(filePath)
  if (parsed === null || parsed.schemaVersion !== EMBEDDING_CONFIG_SCHEMA) return fallback
  const rawBaseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : ''
  const baseUrl = rawBaseUrl !== '' && isAllowedEmbeddingBaseUrl(rawBaseUrl) ? rawBaseUrl : ''
  const model = typeof parsed.model === 'string' && parsed.model.trim() !== '' ? parsed.model.trim().slice(0, 128) : DEFAULT_MODEL
  return {
    enabled: parsed.enabled === true && baseUrl !== '',
    baseUrl,
    model,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
  }
}

export function readEmbeddingConfigView(
  sageRoot: string,
  sealedStore: SealedCredentialStore | null = activeEmbeddingContext?.sageRoot === sageRoot ? (activeEmbeddingContext.sealedStore ?? null) : null,
): EmbeddingConfigView {
  const cfg = readEmbeddingConfig(sageRoot)
  const hasSealed = sealedStore?.hasSecret(EMBEDDING_API_KEY_SECRET_NAME) === true
  const hasEnv = (process.env.SAGE_EMBEDDING_API_KEY?.trim() ?? '') !== ''
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasApiKey: hasSealed || hasEnv,
    updatedAt: cfg.updatedAt,
  }
}

export function resolveSavedEmbeddingRuntimeConfig(
  sageRoot?: string,
  sealedStore?: SealedCredentialStore | null,
): { readonly baseUrl: string; readonly apiKey: string; readonly model: string } | null {
  const effectiveRoot = sageRoot ?? activeEmbeddingContext?.sageRoot
  if (effectiveRoot === undefined || effectiveRoot === '') return null
  const cfg = readEmbeddingConfig(effectiveRoot)
  if (!cfg.enabled || cfg.baseUrl === '') return null
  const store = sealedStore ?? (activeEmbeddingContext?.sageRoot === effectiveRoot ? (activeEmbeddingContext.sealedStore ?? null) : null)
  const apiKey = store?.getSecret(EMBEDDING_API_KEY_SECRET_NAME) ?? process.env.SAGE_EMBEDDING_API_KEY?.trim() ?? ''
  return {
    baseUrl: cfg.baseUrl,
    apiKey,
    model: cfg.model,
  }
}

export function updateEmbeddingConfig(
  sageRoot: string,
  patch: EmbeddingConfigPatch,
  sealedStore: SealedCredentialStore | null = activeEmbeddingContext?.sageRoot === sageRoot ? (activeEmbeddingContext.sealedStore ?? null) : null,
): { readonly ok: true; readonly config: EmbeddingConfigView } | { readonly ok: false; readonly code: 'embedding-url-invalid' | 'embedding-model-invalid' | 'embedding-key-sealed-unavailable' | 'persistence-unavailable' } {
  const prev = readEmbeddingConfig(sageRoot)
  const nextBaseUrl = patch.baseUrl !== undefined ? patch.baseUrl.trim() : prev.baseUrl
  const nextEnabled = patch.enabled ?? prev.enabled
  if (nextBaseUrl !== '' && !isAllowedEmbeddingBaseUrl(nextBaseUrl)) {
    return { ok: false, code: 'embedding-url-invalid' }
  }
  if (nextEnabled && nextBaseUrl === '') {
    return { ok: false, code: 'embedding-url-invalid' }
  }
  const nextModel = patch.model !== undefined ? patch.model.trim() : prev.model
  if (nextModel === '' || nextModel.length > 128) {
    return { ok: false, code: 'embedding-model-invalid' }
  }

  if (patch.clearApiKey === true) {
    sealedStore?.deleteSecret(EMBEDDING_API_KEY_SECRET_NAME)
  } else if (patch.apiKey !== undefined && patch.apiKey.trim() !== '') {
    if (sealedStore === null || !sealedStore.isAvailable()) {
      return { ok: false, code: 'embedding-key-sealed-unavailable' }
    }
    const sealed = sealedStore.setSecret(EMBEDDING_API_KEY_SECRET_NAME, patch.apiKey.trim())
    if (!sealed.ok) return { ok: false, code: 'embedding-key-sealed-unavailable' }
  }

  const nowIso = new Date().toISOString()
  const savedCfg: PersistedEmbeddingConfig = {
    enabled: nextEnabled && nextBaseUrl !== '',
    baseUrl: nextBaseUrl,
    model: nextModel,
    updatedAt: nowIso,
  }
  const written = writeAtomicJson0600(embeddingConfigFilePath(sageRoot), {
    schemaVersion: EMBEDDING_CONFIG_SCHEMA,
    ...savedCfg,
  })
  if (!written.ok) return { ok: false, code: 'persistence-unavailable' }
  return {
    ok: true,
    config: readEmbeddingConfigView(sageRoot, sealedStore),
  }
}
