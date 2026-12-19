import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertDirectory, assertRegularFile, validateSymlinkTree } from './lib.mjs'

function inside(root, candidate) {
  const distance = relative(root, candidate)
  return distance === '' || (distance !== '..' && !distance.startsWith(`..${sep}`) && !isAbsolute(distance))
}

function dependencyPath(root, packageDir, name) {
  const parts = name.startsWith('@') ? name.split('/') : [name]
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(`invalid dependency name: ${name}`)
  }
  let cursor = packageDir
  while (inside(root, cursor)) {
    const manifest = join(cursor, 'node_modules', ...parts, 'package.json')
    if (existsSync(manifest)) {
      const entry = lstatSync(manifest)
      if (entry.isSymbolicLink() || !entry.isFile()) throw new Error(`dependency manifest is not a regular file: ${name}`)
      const canonical = realpathSync(manifest)
      if (!inside(join(root, 'node_modules'), canonical)) {
        throw new Error(`dependency resolves outside runtime node_modules: ${name}`)
      }
      return dirname(canonical)
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return undefined
}

function objectMap(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function readManifest(packageDir) {
  const path = join(packageDir, 'package.json')
  let value
  try {
    value = JSON.parse(readFileSync(path, 'utf8'))
  } catch (cause) {
    throw new Error(`dependency package.json is unreadable: ${path}`, { cause })
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || typeof value.name !== 'string' || value.name === ''
    || typeof value.version !== 'string' || value.version === '') {
    throw new Error(`dependency package.json has an unsupported identity: ${path}`)
  }
  return value
}

export function validateNodeDependencyClosure(runtimeRoot, directDependencies) {
  const root = assertDirectory(runtimeRoot, 'runtime root')
  const nodeModules = assertDirectory(join(root, 'node_modules'), 'runtime node_modules')
  const links = validateSymlinkTree(nodeModules)
  const queue = Object.keys(directDependencies).sort().map(name => ({ from: root, name, optional: false }))
  const visited = new Map()

  while (queue.length > 0) {
    const request = queue.shift()
    const packageDir = dependencyPath(root, request.from, request.name)
    if (packageDir === undefined) {
      if (request.optional) continue
      throw new Error(`runtime dependency is missing from its portable closure: ${request.name}`)
    }
    const key = realpathSync(packageDir)
    if (visited.has(key)) continue
    const manifest = readManifest(key)
    visited.set(key, { name: manifest.name, version: manifest.version })

    const dependencies = objectMap(manifest.dependencies)
    for (const name of Object.keys(dependencies).sort()) queue.push({ from: key, name, optional: false })
    const optionalDependencies = objectMap(manifest.optionalDependencies)
    for (const name of Object.keys(optionalDependencies).sort()) queue.push({ from: key, name, optional: true })
    const peerDependencies = objectMap(manifest.peerDependencies)
    const peerMeta = objectMap(manifest.peerDependenciesMeta)
    for (const name of Object.keys(peerDependencies).sort()) {
      const metadata = objectMap(peerMeta[name])
      queue.push({ from: key, name, optional: metadata.optional === true })
    }
  }

  return Object.freeze({
    packages: [...visited.values()].sort((left, right) => left.name.localeCompare(right.name) || left.version.localeCompare(right.version)),
    symlinks: links.length,
  })
}

function readClosureJsonObject(path, label) {
  assertRegularFile(path, label)
  let value
  try {
    value = JSON.parse(readFileSync(path, 'utf8'))
  } catch (cause) {
    throw new Error(`${label} is not valid JSON: ${path}`, { cause })
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object: ${path}`)
  }
  return value
}

function dependencyPackageDir(canonicalNodeModules, from, name) {
  const parts = name.startsWith('@') ? name.split('/') : [name]
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(`invalid dependency name: ${name}`)
  }
  const canonicalRoot = dirname(canonicalNodeModules)
  let cursor = from
  while (inside(canonicalRoot, cursor)) {
    const manifest = join(cursor, 'node_modules', ...parts, 'package.json')
    if (existsSync(manifest)) {
      const entry = lstatSync(manifest)
      if (entry.isSymbolicLink() || !entry.isFile()) throw new Error(`dependency manifest is not a regular file: ${name}`)
      const packageDir = realpathSync(dirname(manifest))
      if (!inside(canonicalNodeModules, packageDir)) {
        throw new Error(`dependency resolves outside isolated node_modules: ${name}`)
      }
      return packageDir
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return undefined
}

export function pruneInstalledDependencyClosure(nodeModules, directNames) {
  // Normalize via realpathSync before closure walking so symlinked ancestors such as macOS
  // /tmp -> /private/tmp stay in the same physical coordinate frame as resolved package symlinks.
  const canonicalNodeModules = assertDirectory(nodeModules, 'isolated runtime node_modules')
  const virtualStore = assertDirectory(join(canonicalNodeModules, '.pnpm'), 'isolated pnpm virtual store')
  const queue = directNames.map(name => ({ from: dirname(canonicalNodeModules), name, optional: false }))
  const visited = new Set()
  const retainedEntries = new Set()
  while (queue.length > 0) {
    const request = queue.shift()
    const packageDir = dependencyPackageDir(canonicalNodeModules, request.from, request.name)
    if (packageDir === undefined) {
      if (request.optional) continue
      throw new Error(`isolated dependency closure is missing ${request.name}`)
    }
    if (visited.has(packageDir)) continue
    visited.add(packageDir)
    const distance = relative(virtualStore, packageDir)
    if (distance === '..' || distance.startsWith(`..${sep}`) || isAbsolute(distance)) {
      throw new Error(`dependency package escapes the pnpm virtual store: ${request.name}`)
    }
    retainedEntries.add(distance.split(sep)[0])
    const manifest = readClosureJsonObject(join(packageDir, 'package.json'), `dependency package ${request.name}`)
    for (const name of Object.keys(objectMap(manifest.dependencies)).sort()) {
      queue.push({ from: packageDir, name, optional: false })
    }
    for (const name of Object.keys(objectMap(manifest.optionalDependencies)).sort()) {
      queue.push({ from: packageDir, name, optional: true })
    }
    const peerMetadata = objectMap(manifest.peerDependenciesMeta)
    for (const name of Object.keys(objectMap(manifest.peerDependencies)).sort()) {
      queue.push({ from: packageDir, name, optional: objectMap(peerMetadata[name]).optional === true })
    }
  }

  const targetIsRetained = path => {
    try {
      const target = realpathSync(path)
      const distance = relative(virtualStore, target)
      return distance !== '..' && !distance.startsWith(`..${sep}`) && !isAbsolute(distance)
        && retainedEntries.has(distance.split(sep)[0])
    } catch {
      return false
    }
  }
  const pruneBinLinks = root => {
    const bin = join(root, '.bin')
    if (!existsSync(bin)) return
    const entry = lstatSync(bin)
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      throw new Error(`pnpm .bin entry must be a real directory: ${bin}`)
    }
    for (const name of readdirSync(bin)) {
      const command = join(bin, name)
      if (!targetIsRetained(command)) rmSync(command, { recursive: true, force: true })
    }
    if (readdirSync(bin).length === 0) rmdirSync(bin)
  }
  const pruneLinkFarm = (root, skipVirtualStore = false) => {
    if (!existsSync(root)) return
    pruneBinLinks(root)
    for (const name of readdirSync(root)) {
      if (name === '.bin' || (skipVirtualStore && name === '.pnpm')) continue
      const child = join(root, name)
      if (name.startsWith('@')) {
        const entry = lstatSync(child)
        if (entry.isSymbolicLink() || !entry.isDirectory()) {
          rmSync(child, { recursive: true, force: true })
          continue
        }
        for (const packageName of readdirSync(child)) {
          const packageLink = join(child, packageName)
          if (!targetIsRetained(packageLink)) rmSync(packageLink, { recursive: true, force: true })
        }
        if (readdirSync(child).length === 0) rmdirSync(child)
      } else if (!targetIsRetained(child)) {
        rmSync(child, { recursive: true, force: true })
      }
    }
  }
  pruneLinkFarm(canonicalNodeModules, true)
  pruneLinkFarm(join(virtualStore, 'node_modules'))
  for (const name of readdirSync(virtualStore)) {
    const child = join(virtualStore, name)
    if (name === 'node_modules') continue
    const entry = lstatSync(child)
    if (!entry.isDirectory() || entry.isSymbolicLink() || !retainedEntries.has(name)) {
      rmSync(child, { recursive: true, force: true })
    }
  }
  process.stdout.write(`[sage-packaging] runtime dependency closure: ${String(visited.size)} packages in ${String(retainedEntries.size)} pnpm entries\n`)
  return Object.freeze({ packages: visited.size, entries: retainedEntries.size })
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const runtimeRoot = process.argv[2]
  if (runtimeRoot === undefined) {
    process.stderr.write('usage: node node-closure.mjs <runtime-root>\n')
    process.exit(2)
  }
  try {
    const manifest = JSON.parse(readFileSync(join(runtimeRoot, 'package.json'), 'utf8'))
    const result = validateNodeDependencyClosure(runtimeRoot, objectMap(manifest.dependencies))
    process.stdout.write(`${JSON.stringify({ kind: 'node-dependency-closure', ...result })}\n`)
  } catch (error) {
    process.stderr.write(`[sage-packaging] ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  }
}
