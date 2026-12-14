import electronPkg from 'electron'
const { app, session } = electronPkg

const PREFIX = 'SAGE_ELECTRON_PARTITION_ISOLATION_RESULT '
app.disableHardwareAcceleration()

async function run() {
  await app.whenReady()
  const s1 = session.fromPartition('persist:sage_store_real_us')
  const s2 = session.fromPartition('persist:sage_store_real_de')
  if (s1 === s2) throw new Error('two named partitions resolved to the same Electron Session object')

  // Set real cookies in real Chromium cookie databases
  await s1.cookies.set({ url: 'https://sellercentral.amazon.com/dashboard', name: 'session-id', value: 'REAL_US_SESSION_1' })
  await s2.cookies.set({ url: 'https://sellercentral.amazon.com/dashboard', name: 'session-id', value: 'REAL_DE_SESSION_2' })

  const c1 = await s1.cookies.get({ url: 'https://sellercentral.amazon.com' })
  const c2 = await s2.cookies.get({ url: 'https://sellercentral.amazon.com' })

  const isolated = c1.map((c) => c.value).includes('REAL_US_SESSION_1')
    && c2.map((c) => c.value).includes('REAL_DE_SESSION_2')
    && !c1.some((c) => c.value.includes('DE_'))
    && !c2.some((c) => c.value.includes('US_'))

  // Set real Chromium partition proxy configuration with implicit bypass subtracted
  await s1.setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' })
  await s1.closeAllConnections()
  const resolved = await s1.resolveProxy('https://sellercentral.amazon.com')

  // Clear s1; s2 must retain its own cookies completely
  await s1.clearStorageData()
  const c1After = await s1.cookies.get({ url: 'https://sellercentral.amazon.com' })
  const c2After = await s2.cookies.get({ url: 'https://sellercentral.amazon.com' })

  const clean = isolated
    && c1After.length === 0
    && c2After.map((c) => c.value).includes('REAL_DE_SESSION_2')
    && typeof resolved === 'string'

  await s2.clearStorageData()
  return { ok: clean, c1Length: c1.length, c2Length: c2.length, resolvedProxy: resolved }
}

run().then((res) => {
  process.stdout.write(`${PREFIX}${JSON.stringify(res)}\n`, () => app.exit(res.ok ? 0 : 2))
}).catch((err) => {
  process.stderr.write(`probe error: ${err instanceof Error ? err.stack : String(err)}\n`, () => app.exit(1))
})
