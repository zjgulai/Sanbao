import { afterEach, describe, expect, it, vi } from 'vitest'

import { SAGE_ENV_REGISTRY, SAGE_ENV_SCRUB_BOUNDARY } from '../src/base/env-registry.js'
import {
  emitProbeStderr,
  emitProbeStdout,
  isAnyProbeEnabled,
  isProbeEnabled,
  writeProbeStderr,
  writeProbeStdout,
} from '../src/base/probe-log.js'

afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.SAGE_DISPATCH_PROBE
  delete process.env.CREDENTIAL_SEAM_PROBE
  delete process.env.SAGE_CREDENTIAL_PROBE
})

describe('env-registry and probe-log (G-12A / G-12B)', () => {
  it('declares all runtime env categories and scrub boundary without mutating runtime', () => {
    expect(SAGE_ENV_SCRUB_BOUNDARY).toBe('main/runtime/runtime.ts')
    expect(SAGE_ENV_REGISTRY.SAGE_DISPATCH_PROBE.layer).toBe('cross-layer')
    expect(SAGE_ENV_REGISTRY.CREDENTIAL_SEAM_PROBE.scrubbed).toBe(false)
    expect(SAGE_ENV_REGISTRY.SAGE_CREDENTIAL_PROBE.scrubbed).toBe(true)
    expect(SAGE_ENV_REGISTRY.SAGE_OIDC_ISSUER.category).toBe('injected')
    expect(SAGE_ENV_REGISTRY.HTTPS_PROXY.category).toBe('proxy')
    expect(SAGE_ENV_REGISTRY.NODE_OPTIONS.scrubbed).toBe(true)
  })

  it('checks single and multi-flag probe switches dynamically against process.env or injected env', () => {
    expect(isProbeEnabled('SAGE_DISPATCH_PROBE')).toBe(false)
    process.env.SAGE_DISPATCH_PROBE = '1'
    expect(isProbeEnabled('SAGE_DISPATCH_PROBE')).toBe(true)
    expect(isProbeEnabled('SAGE_DISPATCH_PROBE', { SAGE_DISPATCH_PROBE: '0' })).toBe(false)

    expect(isAnyProbeEnabled(['SAGE_CREDENTIAL_PROBE', 'CREDENTIAL_SEAM_PROBE'])).toBe(false)
    process.env.CREDENTIAL_SEAM_PROBE = '1'
    expect(isAnyProbeEnabled(['SAGE_CREDENTIAL_PROBE', 'CREDENTIAL_SEAM_PROBE'])).toBe(true)
  })

  it('routes stderr and stdout probes accurately and preserves tag-only calls', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    emitProbeStderr('SAGE_DISPATCH_PROBE', 'SELECT-PROBE', '{"code":"x"}')
    expect(errSpy).not.toHaveBeenCalled()

    process.env.SAGE_DISPATCH_PROBE = '1'
    emitProbeStderr('SAGE_DISPATCH_PROBE', '[prepare-bundle-refused]')
    writeProbeStderr('ADMISSION-PROBE', '{"state":"dispatched"}')
    expect(errSpy).toHaveBeenNthCalledWith(1, '[prepare-bundle-refused]')
    expect(errSpy).toHaveBeenNthCalledWith(2, 'ADMISSION-PROBE', '{"state":"dispatched"}')

    emitProbeStdout(['SAGE_CREDENTIAL_PROBE', 'CREDENTIAL_SEAM_PROBE'], 'CREDENTIAL-PROBE', 'EACCES', 'denied')
    expect(logSpy).not.toHaveBeenCalled()

    process.env.CREDENTIAL_SEAM_PROBE = '1'
    emitProbeStdout(['SAGE_CREDENTIAL_PROBE', 'CREDENTIAL_SEAM_PROBE'], 'CREDENTIAL-PROBE', 'EACCES', 'denied')
    writeProbeStdout('DESCRIBE-PROBE', '{"n":1}')
    expect(logSpy).toHaveBeenNthCalledWith(1, 'CREDENTIAL-PROBE', 'EACCES', 'denied')
    expect(logSpy).toHaveBeenNthCalledWith(2, 'DESCRIBE-PROBE', '{"n":1}')
  })
})
