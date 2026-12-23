import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function slimPayload(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      slimPayload(fullPath)
    } else if (entry.name.endsWith('.map') || entry.name === '.DS_Store' || entry.name === 'biblio.dbf' || entry.name === 'biblio.dbt') {
      rmSync(fullPath, { force: true })
    } else if (entry.name === 'package.json') {
      sanitizePackageJson(fullPath)
    }
  }
}

function sanitizePackageJson(path) {
  try {
    const content = readFileSync(path, 'utf8')
    const json = JSON.parse(content)
    let changed = false
    
    // Remove fields containing build machine paths
    for (const field of ['_where', '_args']) {
      if (field in json) {
        delete json[field]
        changed = true
      }
    }
    
    // Specifically remove fields that might contain /Users/ paths
    for (const key in json) {
      if (typeof json[key] === 'string' && json[key].includes('/Users/')) {
        // Only strip if it's likely a build artifact path, not a genuine runtime value
        // Safer to just remove suspect keys entirely or sanitize if they are path-like
        // Following instruction: "剥离或脱敏...包含本机 /Users/<username>/... 的私有构建路径字段"
        delete json[key]
        changed = true
      }
    }
    
    if (changed) {
      writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`)
    }
  } catch (e) {
    // Ignore non-JSON or broken package.json files
  }
}
