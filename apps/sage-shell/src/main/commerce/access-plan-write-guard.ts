/**
 * Wave H2 SANBAO-10 / RT-025: root-boundary-contained `0600` file write helper shared by
 * AccessPlan mounters and ownership rollback without creating a value-import cycle.
 */
import { existsSync, lstatSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'

let atomicWriteCounter = 0

export function writeControlledFile0600(
  rootBoundary: string,
  targetPath: string,
  payload: string | Uint8Array,
): boolean {
  const resolvedRoot = resolve(rootBoundary)
  const resolvedTarget = resolve(targetPath)
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + sep)) return false
  try {
    const parentDir = dirname(resolvedTarget)
    if (existsSync(parentDir) && lstatSync(parentDir).isSymbolicLink()) return false
    mkdirSync(parentDir, { recursive: true, mode: 0o700 })
    if (lstatSync(parentDir).isSymbolicLink()) return false
    if (existsSync(resolvedTarget) && lstatSync(resolvedTarget).isSymbolicLink()) return false
    const tmpPath = `${resolvedTarget}.tmp-${String(process.pid)}-${String(++atomicWriteCounter)}`
    writeFileSync(tmpPath, payload, { mode: 0o600 })
    renameSync(tmpPath, resolvedTarget)
    return true
  } catch {
    return false
  }
}
