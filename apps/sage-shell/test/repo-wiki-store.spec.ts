import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DATA_FILES } from '../src/persistence/data-files.js'
import {
  REPO_WIKI_MAX_FILE_BYTES,
  REPO_WIKI_MAX_FILES,
  REPO_WIKI_SCHEMA,
  createRepoWikiStore,
  repoWikiIndexPath,
} from '../src/main/knowledge/repo-wiki-store.js'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('repo-wiki-store (E2E-02)', () => {
  it('scans a normal repository, skips ignored directories, and persists atomic 0600 index via DATA_FILES', () => {
    const sageRoot = makeTempDir('sage-wiki-root-')
    const repoRoot = makeTempDir('sage-wiki-repo-')

    mkdirSync(join(repoRoot, 'src', 'auth'), { recursive: true })
    mkdirSync(join(repoRoot, 'docs'), { recursive: true })
    mkdirSync(join(repoRoot, 'node_modules', 'secret-pkg'), { recursive: true })
    mkdirSync(join(repoRoot, '.git', 'objects'), { recursive: true })
    mkdirSync(join(repoRoot, 'dist'), { recursive: true })
    mkdirSync(join(repoRoot, '.venv', 'lib'), { recursive: true })

    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({
      name: 'demo-commerce-app',
      scripts: { build: 'tsc', test: 'vitest' },
      dependencies: { react: '^19.0.0', typescript: '^5.8.0' },
    }))
    writeFileSync(join(repoRoot, 'src', 'index.ts'), 'export function main() { return "ok" }\n')
    writeFileSync(join(repoRoot, 'src', 'auth', 'login.ts'), 'export const auth = true\n')
    writeFileSync(join(repoRoot, 'docs', 'README.md'), '# Demo Docs\n')

    writeFileSync(join(repoRoot, 'node_modules', 'secret-pkg', 'index.js'), 'NODE_MODULES_MUST_IGNORE\n')
    writeFileSync(join(repoRoot, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(join(repoRoot, 'dist', 'bundle.js'), 'DIST_MUST_IGNORE\n')
    writeFileSync(join(repoRoot, '.venv', 'lib', 'mod.py'), 'VENV_MUST_IGNORE\n')

    expect(repoWikiIndexPath(sageRoot)).toBe(join(sageRoot, DATA_FILES.repoWikiIndex))

    const store = createRepoWikiStore(sageRoot)
    expect(store.read()).toEqual({ state: 'read', projects: [] })

    const outcome = store.generate({
      workspaceId: 'ws-demo',
      title: 'Demo Commerce',
      repoRoot,
      now: '2026-12-01T10:00:00.000Z',
    })
    expect(outcome.state).toBe('generated')
    if (outcome.state !== 'generated') return

    expect(outcome.project.status).toBe('generated')
    expect(outcome.project.pageCount).toBe(4)
    expect(outcome.project.pages.map((p) => p.kind)).toEqual(['overview', 'module-tree', 'key-entries', 'tech-stack'])
    expect(outcome.project.cardCount).toBeGreaterThanOrEqual(2)
    expect(outcome.project.truncated).toBe(false)
    expect(outcome.project.scannedFiles).toBe(4)

    const serialized = readFileSync(repoWikiIndexPath(sageRoot), 'utf8')
    expect(serialized).toContain(REPO_WIKI_SCHEMA)
    expect(serialized).not.toContain('NODE_MODULES_MUST_IGNORE')
    expect(serialized).not.toContain('DIST_MUST_IGNORE')
    expect(serialized).not.toContain('VENV_MUST_IGNORE')
    expect(serialized).toContain('react')
    expect(statSync(repoWikiIndexPath(sageRoot)).mode & 0o777).toBe(0o600)

    const reread = store.read()
    expect(reread.state).toBe('read')
    if (reread.state === 'read') {
      expect(reread.projects).toHaveLength(1)
      expect(reread.projects[0]?.workspaceId).toBe('ws-demo')
      expect(reread.projects[0]?.pageCount).toBe(4)
    }
  })

  it('skips inner symlinks without leaking external content and records failed status for symlinked repoRoot', () => {
    const sageRoot = makeTempDir('sage-wiki-sym-root-')
    const repoRoot = makeTempDir('sage-wiki-sym-repo-')
    const outsideDir = makeTempDir('sage-wiki-outside-')

    writeFileSync(join(outsideDir, 'leak.txt'), 'OUTSIDE_SECRET_DO_NOT_READ\n')
    mkdirSync(join(repoRoot, 'src'), { recursive: true })
    writeFileSync(join(repoRoot, 'src', 'app.ts'), 'export const app = 1\n')
    symlinkSync(join(outsideDir, 'leak.txt'), join(repoRoot, 'src', 'escape-file.txt'))
    symlinkSync(outsideDir, join(repoRoot, 'escape-dir'))

    const store = createRepoWikiStore(sageRoot)
    const okOutcome = store.generate({
      workspaceId: 'ws-safe',
      title: 'Safe Scan',
      repoRoot,
      now: '2026-12-01T10:01:00.000Z',
    })
    expect(okOutcome.state).toBe('generated')
    if (okOutcome.state === 'generated') {
      expect(okOutcome.project.skippedSymlinks).toBe(2)
      expect(JSON.stringify(okOutcome.project)).not.toContain('OUTSIDE_SECRET_DO_NOT_READ')
    }

    const symlinkRepo = join(makeTempDir('sage-wiki-parent-'), 'repo-link')
    symlinkSync(repoRoot, symlinkRepo)
    const failOutcome = store.generate({
      workspaceId: 'ws-sym-root',
      title: 'Symlink Root',
      repoRoot: symlinkRepo,
      now: '2026-12-01T10:02:00.000Z',
    })
    expect(failOutcome.state).toBe('failed')
    if (failOutcome.state === 'failed') {
      expect(failOutcome.code).toBe('repo-wiki-symlink-forbidden')
      expect(failOutcome.project.status).toBe('failed')
      expect(failOutcome.project.failureCode).toBe('repo-wiki-symlink-forbidden')
    }
  })

  it('caps scanning at 256 files and 64KB per file while skipping binary files', () => {
    expect(REPO_WIKI_MAX_FILES).toBe(256)
    expect(REPO_WIKI_MAX_FILE_BYTES).toBe(64 * 1024)

    const sageRoot = makeTempDir('sage-wiki-cap-root-')
    const repoRoot = makeTempDir('sage-wiki-cap-repo-')
    mkdirSync(join(repoRoot, 'files'), { recursive: true })

    // Create 1 oversized file (reads only first 64KB), 1 binary file, and 265 normal files (> 256 limit)
    const oversized = `${'A'.repeat(REPO_WIKI_MAX_FILE_BYTES + 1024)}TAIL_MARKER_BEYOND_64KB`
    writeFileSync(join(repoRoot, '000-large.txt'), oversized)
    writeFileSync(join(repoRoot, '001-binary.bin'), Buffer.from([0x00, 0x01, 0x02, 0x03]))
    for (let i = 0; i < 265; i += 1) {
      writeFileSync(join(repoRoot, 'files', `mod-${String(i).padStart(3, '0')}.ts`), `export const v${String(i)} = ${String(i)}\n`)
    }

    const store = createRepoWikiStore(sageRoot)
    const outcome = store.generate({
      workspaceId: 'ws-large',
      title: 'Large Repo',
      repoRoot,
      now: '2026-12-01T10:03:00.000Z',
    })
    expect(outcome.state).toBe('generated')
    if (outcome.state === 'generated') {
      expect(outcome.project.scannedFiles).toBe(REPO_WIKI_MAX_FILES)
      expect(outcome.project.truncated).toBe(true)
      expect(JSON.stringify(outcome.project)).not.toContain('TAIL_MARKER_BEYOND_64KB')
    }
  })

  it('refuses overwriting corrupt index unless recoverCorrupt is explicitly true with backup', () => {
    const sageRoot = makeTempDir('sage-wiki-corrupt-root-')
    const repoRoot = makeTempDir('sage-wiki-corrupt-repo-')
    writeFileSync(join(repoRoot, 'index.ts'), 'export const x = 1\n')

    const idxPath = repoWikiIndexPath(sageRoot)
    mkdirSync(join(idxPath, '..'), { recursive: true })
    writeFileSync(idxPath, '{broken-json')

    const store = createRepoWikiStore(sageRoot)
    expect(store.read()).toEqual({ state: 'unavailable', reason: 'repo-wiki-store-unavailable' })

    const refused = store.generate({ workspaceId: 'ws-1', title: 'Demo', repoRoot })
    expect(refused).toEqual({ state: 'unavailable', reason: 'repo-wiki-store-unavailable' })
    expect(readFileSync(idxPath, 'utf8')).toBe('{broken-json')

    const recovered = store.generate({
      workspaceId: 'ws-1',
      title: 'Demo',
      repoRoot,
      now: '2026-12-01T10:04:00.000Z',
      recoverCorrupt: true,
    })
    expect(recovered.state).toBe('generated')
    const filesInDir = readdirSync(join(idxPath, '..'))
    expect(filesInDir.some((name) => name.startsWith('index.json.corrupt.'))).toBe(true)
    expect(store.read().state).toBe('read')
  })
})
