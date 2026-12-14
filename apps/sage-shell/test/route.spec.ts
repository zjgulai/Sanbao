import { describe, expect, it } from 'vitest'
import { routeSchemeRequest } from '../src/main/route.js'

describe('routeSchemeRequest', () => {
  it('serves the app hostname and rejects every other one', () => {
    expect(routeSchemeRequest(new URL('dsh-app://app/index.html'))).toEqual({ target: 'app' })
    expect(routeSchemeRequest(new URL('dsh-app://shell/plugin-manager.html'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://evil/index.html'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://app:123/index.html'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://app/index.html?unexpected=true'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://app/index.html#matter-clipper'))).toEqual({ target: 'app' })
    expect(routeSchemeRequest(new URL('dsh-app://app/index.html#matter-clipper-x'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://app/index.html#matter-clipper?x=1'))).toEqual({ target: 'reject' })
  })

  it('admits /.sage/* service reads with the route grammar query, still rejects creds/port/fragment', () => {
    expect(routeSchemeRequest(new URL('dsh-app://app/.sage/extensions/catalog?v=2&mode=sources'))).toEqual({ target: 'app' })
    expect(routeSchemeRequest(new URL('dsh-app://app/.sage/extensions/catalog?limit=24'))).toEqual({ target: 'app' })
    expect(routeSchemeRequest(new URL('dsh-app://app/.sage/state'))).toEqual({ target: 'app' })
    expect(routeSchemeRequest(new URL('dsh-app://app/.sage/extensions/catalog?v=2#frag'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://app:123/.sage/state'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://user@app/.sage/state'))).toEqual({ target: 'reject' })
    expect(routeSchemeRequest(new URL('dsh-app://app/other/page?x=1'))).toEqual({ target: 'reject' })
  })
})
