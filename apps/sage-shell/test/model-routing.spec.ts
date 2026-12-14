import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { ROUTING_POLICY_SCHEMA, classifyRouteTier, createRouteHealthTracker, isRuntimeFailoverFailure, readRoutingPolicy, resolveFailoverChain, resolveRouteChain, routingPolicyPath } from '../src/main/settings/model-routing.js'

/** A17 ①: task kinds are presets; a miss keeps the deployment default instead of inventing one. */

const write = (dir: string, payload: unknown): void => {
  mkdirSync(join(dir, 'model-routing'), { recursive: true })
  writeFileSync(routingPolicyPath(dir), typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf8')
}

const rule = (preset: string, model: string) => ({ preset, primary: { provider: 'deepseek', model }, fallbacks: [{ provider: 'deepseek', model: 'deepseek-chat' }] })

describe('per-preset routing policy (A17)', () => {
  it('reads an absent file as an honest empty policy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      expect(readRoutingPolicy(dir)).toEqual({ state: 'read', rules: [] })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('resolves the primary then the fallbacks for a named preset', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [rule('agt-001', 'deepseek-reasoner')] })
      const policy = readRoutingPolicy(dir)
      if (policy.state !== 'read') throw new Error('expected read')
      expect(resolveRouteChain(policy.rules, 'agt-001')).toEqual([
        { provider: 'deepseek', model: 'deepseek-reasoner' },
        { provider: 'deepseek', model: 'deepseek-chat' },
      ])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('answers no chain for an unlisted preset rather than guessing a default', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [rule('agt-001', 'deepseek-reasoner')] })
      const policy = readRoutingPolicy(dir)
      if (policy.state !== 'read') throw new Error('expected read')
      expect(resolveRouteChain(policy.rules, 'standard')).toEqual([])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('treats malformed content, duplicate presets and too many fallbacks as unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-'))
    try {
      write(dir, '{broken')
      expect(readRoutingPolicy(dir)).toEqual({ state: 'unavailable' })
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [rule('agt-001', 'a'), rule('agt-001', 'b')] })
      expect(readRoutingPolicy(dir)).toEqual({ state: 'unavailable' })
      write(dir, { schemaVersion: ROUTING_POLICY_SCHEMA, rules: [{ preset: 'agt-001', primary: { provider: 'p', model: 'm' }, fallbacks: Array(4).fill({ provider: 'p', model: 'm' }) }] })
      expect(readRoutingPolicy(dir)).toEqual({ state: 'unavailable' })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('writing the routing policy (A17)', () => {
  it('round-trips a valid set and rejects the invalid ones without touching the file', async () => {
    const { writeRoutingPolicy } = await import('../src/main/settings/model-routing.js')
    const dir = mkdtempSync(join(tmpdir(), 'sage-routing-w-'))
    try {
      expect(writeRoutingPolicy(dir, [rule('agt-001', 'deepseek-reasoner')])).toEqual({ ok: true })
      const read = readRoutingPolicy(dir)
      if (read.state !== 'read') throw new Error('expected read')
      expect(read.rules.map((entry) => entry.preset)).toEqual(['agt-001'])

      expect(writeRoutingPolicy(dir, [rule('agt-001', 'a'), rule('agt-001', 'b')])).toEqual({ ok: false, code: 'routing-rule-duplicate' })
      expect(writeRoutingPolicy(dir, [{ preset: 'BAD PRESET', primary: { provider: 'p', model: 'm' }, fallbacks: [] }])).toEqual({ ok: false, code: 'routing-rule-invalid' })
      const after = readRoutingPolicy(dir)
      if (after.state !== 'read') throw new Error('expected read')
      expect(after.rules.map((entry) => entry.primary.model)).toEqual(['deepseek-reasoner'])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('ADR-0670 T1 model failover tiers and runtime failures', () => {
  it('classifies cloud, proxy and local Ollama/LM Studio routes', () => {
    expect(classifyRouteTier({ provider: 'deepseek' })).toBe('cloud')
    expect(classifyRouteTier({ provider: 'openai' })).toBe('cloud')
    expect(classifyRouteTier({ provider: 'relay-proxy' })).toBe('proxy')
    expect(classifyRouteTier({ provider: 'custom-gateway' })).toBe('proxy')
    expect(classifyRouteTier({ provider: 'ollama-local' })).toBe('local')
    expect(classifyRouteTier({ provider: 'lmstudio-local' })).toBe('local')
    expect(classifyRouteTier({ provider: 'self-hosted', baseURL: 'http://127.0.0.1:11434/v1' })).toBe('local')
    expect(classifyRouteTier({ provider: 'self-hosted', baseURL: 'http://192.168.1.2:1234/v1' })).toBe('local')
    expect(classifyRouteTier({ provider: 'self-hosted', baseURL: 'https://proxy.example.com/v1' })).toBe('proxy')
  })

  it('orders Primary Cloud → Secondary Proxy → Local Ollama/LM Studio and dedupes local routes', () => {
    const rules = [{
      preset: 'agt-001',
      primary: { provider: 'deepseek', model: 'deepseek-chat' },
      fallbacks: [
        { provider: 'ollama-local', model: 'qwen2.5:7b' },
        { provider: 'relay-proxy', model: 'gpt-4o' },
        { provider: 'lmstudio-local', model: 'qwen2.5:14b' },
      ],
    }]
    expect(resolveFailoverChain(rules, 'agt-001')).toEqual([
      { provider: 'deepseek', model: 'deepseek-chat' },
      { provider: 'relay-proxy', model: 'gpt-4o' },
      { provider: 'ollama-local', model: 'qwen2.5:7b' },
      { provider: 'lmstudio-local', model: 'qwen2.5:14b' },
    ])
    expect(resolveFailoverChain(rules, 'agt-001', {
      localRoutes: [
        { provider: 'ollama-local', model: 'qwen2.5:7b' },
        { provider: 'ollama-local', model: 'llama3.2:latest' },
      ],
    }).map((choice) => `${choice.provider}/${choice.model}`)).toEqual([
      'deepseek/deepseek-chat',
      'relay-proxy/gpt-4o',
      'ollama-local/qwen2.5:7b',
      'lmstudio-local/qwen2.5:14b',
      'ollama-local/llama3.2:latest',
    ])
    expect(resolveFailoverChain(rules, 'standard')).toEqual([])
  })

  it('triggers failover on 401/429/5xx provider failures, not caller mistakes', () => {
    expect(isRuntimeFailoverFailure({ code: 'AUTH', status: 401 })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'RATE_LIMIT', status: 429 })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'SERVER', status: 503 })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'http-429-rate-limit' })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'TIMEOUT' })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'TRANSPORT' })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'QUOTA' })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'bridge-provider-failed' })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'session/model-unavailable' })).toBe(true)
    expect(isRuntimeFailoverFailure({ code: 'ABORTED' })).toBe(false)
    expect(isRuntimeFailoverFailure({ code: 'CONTEXT_WINDOW_EXCEEDED', status: 400 })).toBe(false)
    expect(isRuntimeFailoverFailure({ code: 'UNKNOWN_MODEL', status: 404 })).toBe(false)
    expect(isRuntimeFailoverFailure({ code: 'UNKNOWN' })).toBe(false)
  })

  it('cools down a failed route with a bounded in-memory window that expires', () => {
    let now = 1_000_000
    const health = createRouteHealthTracker({ nowMs: () => now, rateLimitCooldownMs: 60_000, defaultCooldownMs: 180_000 })
    const primary = { provider: 'deepseek', model: 'deepseek-chat' }
    const proxy = { provider: 'relay-proxy', model: 'gpt-4o' }
    expect(health.isCoolingDown(primary)).toBe(false)
    health.markFailure(primary, { code: 'RATE_LIMIT', status: 429 })
    expect(health.isCoolingDown(primary)).toBe(true)
    expect(health.isCoolingDown(proxy)).toBe(false)
    now += 59_999
    expect(health.isCoolingDown(primary)).toBe(true)
    now += 2
    expect(health.isCoolingDown(primary)).toBe(false)
    health.markFailure(proxy, { code: 'SERVER', status: 500 })
    now += 179_999
    expect(health.isCoolingDown(proxy)).toBe(true)
    now += 2
    expect(health.isCoolingDown(proxy)).toBe(false)
  })
})
