#!/usr/bin/env node
/**
 * Build and serve the Zero-Fork Web Harness over loopback HTTP for local inspection or live Host proxy.
 * Usage: node scripts/dev-web-harness.mjs [--port 4173] [--subpath /] [--api-origin http://127.0.0.1:9464]
 */
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'

import { buildWebHarness } from './build-web-harness.mjs'

const MIME_BY_EXT = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
})

function parseArgs(argv) {
  const opts = { port: 4173, subpath: '/', apiOrigin: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--port' && argv[i + 1]) opts.port = Number(argv[++i])
    else if (token === '--subpath' && argv[i + 1]) opts.subpath = argv[++i]
    else if (token === '--api-origin' && argv[i + 1]) opts.apiOrigin = argv[++i]
  }
  if (!opts.subpath.startsWith('/')) opts.subpath = `/${opts.subpath}`
  if (!opts.subpath.endsWith('/')) opts.subpath = `${opts.subpath}/`
  return opts
}

function safeStaticPath(rootDir, relPath) {
  const normalized = relPath === '' ? 'index.html' : relPath.replace(/^\/+/u, '')
  if (normalized.includes('..') || normalized.includes('\\')) return null
  const resolved = resolve(rootDir, normalized)
  const rootPrefix = rootDir.endsWith('/') ? rootDir : `${rootDir}/`
  if (resolved !== rootDir && !resolved.startsWith(rootPrefix)) return null
  if (!existsSync(resolved) || !statSync(resolved).isFile()) return null
  return resolved
}

export async function startWebHarnessServer(options = {}) {
  const summary = await buildWebHarness(options.outDir === undefined ? {} : { outDir: options.outDir })
  const rootDir = summary.outDir
  const prefix = (options.subpath ?? '/').endsWith('/') ? (options.subpath ?? '/') : `${options.subpath}/`
  const apiOrigin = options.apiOrigin ?? ''

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    let pathname = url.pathname

    const liveProxyPrefix = `${prefix}_live_proxy/`
    if (apiOrigin !== '' && pathname.startsWith(liveProxyPrefix)) {
      const upstreamPath = `/${pathname.slice(liveProxyPrefix.length)}${url.search}`
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined
        const upstream = await fetch(`${apiOrigin}${upstreamPath}`, {
          method: req.method ?? 'GET',
          headers: req.headers['content-type'] ? { 'content-type': String(req.headers['content-type']) } : {},
          ...(body === undefined || req.method === 'GET' || req.method === 'HEAD' ? {} : { body }),
        })
        res.statusCode = upstream.status
        const contentType = upstream.headers.get('content-type')
        if (contentType) res.setHeader('content-type', contentType)
        res.setHeader('cache-control', 'no-store')
        if (upstream.body === null) {
          res.end()
        } else {
          Readable.fromWeb(upstream.body).pipe(res)
        }
      } catch (err) {
        res.statusCode = 502
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
      }
      return
    }

    if (prefix !== '/' && pathname.startsWith(prefix)) {
      pathname = pathname.slice(prefix.length)
    } else if (prefix !== '/' && pathname === prefix.slice(0, -1)) {
      res.statusCode = 302
      res.setHeader('location', `${prefix}${url.search}`)
      res.end()
      return
    }

    const filePath = safeStaticPath(rootDir, pathname)
    if (filePath === null) {
      res.statusCode = 404
      res.setHeader('content-type', 'text/plain; charset=utf-8')
      res.end('Not Found')
      return
    }
    const ext = extname(filePath)
    res.statusCode = 200
    res.setHeader('content-type', MIME_BY_EXT[ext] ?? 'application/octet-stream')
    res.setHeader('cache-control', ext === '.html' || ext === '.js' ? 'no-store' : 'public, max-age=3600')
    res.end(readFileSync(filePath))
  })

  await new Promise((resolvePromise) => {
    server.listen(options.port ?? 0, '127.0.0.1', resolvePromise)
  })
  const addr = server.address()
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0
  return { server, port, url: `http://127.0.0.1:${String(port)}${prefix}`, summary }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseArgs(process.argv.slice(2))
  const { url, summary } = await startWebHarnessServer(opts)
  process.stdout.write(`dev-web-harness listening at ${url} (bundle ${summary.bundleBytes} bytes, fonts=${summary.fontCount}, avatars=${summary.themedAvatarCount}+${summary.fallbackAvatarCount})\n`)
}
