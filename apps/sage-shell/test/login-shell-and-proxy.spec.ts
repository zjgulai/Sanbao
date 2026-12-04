import { describe, expect, it } from 'vitest'

import { extractSentinelPath, mergePosixPaths, resolveLoginShellPath } from '../src/main/shell/login-shell-env.js'
import { resolveHostRuntime } from '../src/main/runtime/runtime.js'
import { parseChromiumProxyString, resolveSystemProxyEnv } from '../src/main/shell/system-proxy.js'
import { resolveSagePaths } from '../src/profile/paths.js'

describe('S01: login-shell PATH inheritance & system proxy bridge', () => {
  it('extracts PATH strictly between sentinels despite noisy shell startup banners', async () => {
    const noisy = [
      'Welcome to Oh My Zsh!',
      '(base) activating conda hook...',
      '__SAGE_LOGIN_PATH_START__/opt/homebrew/bin:/Users/alice/.local/bin:/usr/bin:/bin__SAGE_LOGIN_PATH_END__',
      'bye from trap',
    ].join('\n')
    expect(extractSentinelPath(noisy)).toBe('/opt/homebrew/bin:/Users/alice/.local/bin:/usr/bin:/bin')

    const result = await resolveLoginShellPath({
      platform: 'darwin',
      env: { SHELL: '/bin/zsh', PATH: '/usr/bin:/bin:/usr/sbin' },
      runProbe: async () => noisy,
    })
    expect(result).toEqual({
      path: '/opt/homebrew/bin:/Users/alice/.local/bin:/usr/bin:/bin:/usr/sbin',
      source: 'inherited',
    })
  })

  it('rejects relative or control-character PATH entries and falls back cleanly on timeout', async () => {
    expect(mergePosixPaths('.:relative:/opt/homebrew/bin:/bad\u0000dir:/usr/local/bin', '/usr/bin:/opt/homebrew/bin'))
      .toBe('/opt/homebrew/bin:/usr/local/bin:/usr/bin')

    const timedOut = await resolveLoginShellPath({
      platform: 'darwin',
      env: { PATH: '/usr/bin:/bin' },
      runProbe: async () => null,
    })
    expect(timedOut).toEqual({
      path: '/usr/bin:/bin',
      source: 'fallback',
      reason: 'probe-failed-or-timed-out',
    })

    const win = await resolveLoginShellPath({
      platform: 'win32',
      env: { PATH: 'C:\\Windows\\System32' },
      runProbe: async () => { throw new Error('must not spawn on Windows') },
    })
    expect(win).toEqual({ path: 'C:\\Windows\\System32', source: 'skipped' })
  })

  it('parses Chromium PAC proxy directives and never overrides explicit proxy env', async () => {
    expect(parseChromiumProxyString('DIRECT')).toBeUndefined()
    expect(parseChromiumProxyString('PROXY 127.0.0.1:7890; DIRECT')).toBe('http://127.0.0.1:7890')
    expect(parseChromiumProxyString('SOCKS5 [::1]:1080; DIRECT')).toBe('socks5://[::1]:1080')
    expect(parseChromiumProxyString('HTTPS proxy.corp.example:8443')).toBe('https://proxy.corp.example:8443')
    expect(parseChromiumProxyString('PROXY bad host:99999')).toBeUndefined()

    const bridged = await resolveSystemProxyEnv({
      env: { PATH: '/usr/bin' },
      resolveProxy: async () => 'PROXY 127.0.0.1:7890; DIRECT',
    })
    expect(bridged).toEqual({
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      HTTP_PROXY: 'http://127.0.0.1:7890',
    })

    const explicitPreserved = await resolveSystemProxyEnv({
      env: { HTTPS_PROXY: 'http://10.0.0.2:3128' },
      resolveProxy: async () => 'PROXY 127.0.0.1:7890',
    })
    expect(explicitPreserved).toEqual({})
  })

  it('wires loginShellPath and proxyEnv into resolveHostRuntime while keeping variable scrubbing', () => {
    const paths = resolveSagePaths({ home: '/tmp/sage-home', platform: 'darwin', root: '/tmp/sage-root' })
    const runtime = resolveHostRuntime({
      execPath: '/Applications/Sage.app/Contents/MacOS/Sage',
      paths,
      activeProfile: {
        generation: 'gen-1',
        profileDir: '/tmp/sage-root/profiles/gen-1',
        manifestSha256: 'a'.repeat(64),
        activatedAt: '2026-11-22T00:00:00.000Z',
      },
      env: {
        PATH: '/usr/bin:/bin',
        SAGE_SECRET_INTERNAL: 'scrubbed',
        npm_config_registry: 'scrubbed',
      },
      loginShellPath: '/opt/homebrew/bin:/usr/bin:/bin',
      proxyEnv: { HTTPS_PROXY: 'http://127.0.0.1:7890', HTTP_PROXY: 'http://127.0.0.1:7890' },
    })
    expect(runtime.env.PATH).toBe('/opt/homebrew/bin:/usr/bin:/bin')
    expect(runtime.env.HTTPS_PROXY).toBe('http://127.0.0.1:7890')
    expect(runtime.env.SAGE_SECRET_INTERNAL).toBeUndefined()
    expect(runtime.env.npm_config_registry).toBeUndefined()
    expect(runtime.env.ELECTRON_RUN_AS_NODE).toBe('1')
  })
})
