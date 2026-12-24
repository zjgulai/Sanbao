/**
 * Low-level HTTP, redaction and formatting helpers for the Epoch 1.4 wire acceptance script.
 */
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import net from 'node:net'

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

function safeError(error, limit = 800) {
  let message = String(error?.message ?? error)
  message = message
    .replace(/Bearer\s+[A-Za-z0-9._~-]+/gu, 'Bearer <redacted>')
    .replace(/sk-sage-[0-9a-f]{4}-[a-z2-7]{32}/gu, 'sk-sage-<redacted>')
    .replace(/sessionid=[^;\s]+/gu, 'sessionid=<redacted>')
    .replace(/csrftoken=[^;\s]+/gu, 'csrftoken=<redacted>')
    .replace(/eyJ[A-Za-z0-9._-]{20,}/gu, '<jwt-redacted>')
  return message.slice(0, limit)
}

function httpJson({ port, path, method = 'GET', headers = {}, body, timeoutMs = 20_000, maxBytes = 4 * 1024 * 1024 }) {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false
    const finish = (ok, value) => {
      if (settled) return
      settled = true
      if (ok) resolvePromise(value)
      else rejectPromise(value)
    }
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
    const requestHeaders = {
      Accept: 'application/json',
      Connection: 'close',
      ...headers,
    }
    if (payload !== null && requestHeaders['Content-Length'] === undefined) {
      requestHeaders['Content-Length'] = String(payload.length)
    }
    const req = http.request({
      host: '127.0.0.1', port, path, method, headers: requestHeaders, agent: false,
    }, (res) => {
      const chunks = []
      let total = 0
      res.on('data', (chunk) => {
        total += chunk.length
        if (total <= maxBytes) chunks.push(chunk)
      })
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch { /* preserve non-JSON body */ }
        finish(true, { status: res.statusCode ?? 0, headers: res.headers, text, json })
      })
      res.on('error', (error) => finish(false, new Error(`response error: ${error.message}`)))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout after ${timeoutMs}ms`)))
    req.on('error', (error) => finish(false, new Error(`request ${method} ${path} failed: ${error.message}`)))
    if (payload !== null) req.write(payload)
    req.end()
  })
}

function isTcpOpen(port, timeoutMs = 350) {
  return new Promise((resolvePromise) => {
    let settled = false
    const socket = net.connect({ host: '127.0.0.1', port })
    const finish = (value) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolvePromise(value)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

function makeStoreToken(accountId) {
  const hex = accountId.replace(/-/gu, '')
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567'
  const bytes = randomBytes(32)
  let suffix = ''
  for (let i = 0; i < 32; i += 1) suffix += alphabet[bytes[i] % alphabet.length]
  return `sk-sage-${hex.slice(0, 4)}-${suffix}`
}

function compactHttpResult(result, extra = {}) {
  const json = result.json
  return {
    status: result.status,
    state: json && typeof json.state === 'string' ? json.state : null,
    code: json && typeof json.code === 'string' ? json.code : null,
    errorCode: json && json.error && typeof json.error.code === 'string' ? json.error.code : null,
    errorMessage: json && json.error && typeof json.error.message === 'string' ? json.error.message.slice(0, 300) : null,
    ...extra,
  }
}


export { sha256Hex, safeError, httpJson, isTcpOpen, makeStoreToken, compactHttpResult }
