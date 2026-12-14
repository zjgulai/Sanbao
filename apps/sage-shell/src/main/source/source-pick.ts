import { lstatSync } from 'node:fs'
import { basename } from 'node:path'

import { MAX_KNOWLEDGE_IMPORT_CHARS, type ImportSourcePickOutcome, type SkillSourcePickOutcome } from '../../appservice/contracts.js'
import { parseDocumentBuffer } from '../knowledge/document-parser.js'
import { admitSourceBytes, admitSourceFile } from './source-admission.js'
import { issueSourceArchiveToken, issueSourceToken } from './source-token-store.js'
import { scanSkillBundleDir, scanSkillBundleZip } from '../extensions/skill-bundle-scan.js'

/**
 * BR-65 / RG03: main-owned source picks. The renderer asks for a pick; main
 * shows the native dialog (caller-injected), admits the chosen source against
 * the protected root, fingerprints it, and issues an opaque single-use token.
 * Submit re-verifies — the token, never renderer bytes or paths, is provenance.
 * The outcome types live in appservice/contracts.ts — the wire is their only home.
 */

export function pickImportSource(
  protectedRoots: readonly string[],
  absolutePath: string,
): ImportSourcePickOutcome {
  const admitted = admitSourceFile(protectedRoots, absolutePath)
  if (admitted.state === 'refused') return { state: 'refused', code: admitted.code }
  if (admitted.text.length > MAX_KNOWLEDGE_IMPORT_CHARS) return { state: 'refused', code: 'source-too-large' }
  const token = issueSourceToken('document-import', [{
    rel: '',
    canonicalPath: admitted.canonicalPath,
    sha256: admitted.sha256,
    size: admitted.size,
    mtimeMs: admitted.mtimeMs,
  }])
  return { state: 'picked', fileName: basename(admitted.canonicalPath), text: admitted.text, token }
}

/** BC-07: Async document picker supporting .pdf / .docx / .xlsx / UTF-8 text while keeping byte-level SHA-256 binding. */
export async function pickImportSourceAsync(
  protectedRoots: readonly string[],
  absolutePath: string,
): Promise<ImportSourcePickOutcome> {
  const admitted = admitSourceBytes(protectedRoots, absolutePath)
  if (admitted.state === 'refused') return { state: 'refused', code: admitted.code }
  const fileName = basename(admitted.canonicalPath)
  const parsed = await parseDocumentBuffer(fileName, admitted.bytes)
  if (!parsed.ok) return { state: 'refused', code: parsed.code }
  if (parsed.text.length > MAX_KNOWLEDGE_IMPORT_CHARS) return { state: 'refused', code: 'source-too-large' }
  const token = issueSourceToken('document-import', [{
    rel: '',
    canonicalPath: admitted.canonicalPath,
    sha256: admitted.sha256,
    size: admitted.size,
    mtimeMs: admitted.mtimeMs,
  }])
  return { state: 'picked', fileName, text: parsed.text, token }
}

export function pickSkillSource(
  protectedRoots: readonly string[],
  dirPath: string,
): SkillSourcePickOutcome {
  let isZipFile = false
  try {
    const st = lstatSync(dirPath)
    isZipFile = st.isFile() && dirPath.toLowerCase().endsWith('.zip')
  } catch {
    isZipFile = false
  }
  if (isZipFile) {
    const admitted = admitSourceBytes(protectedRoots, dirPath)
    if (admitted.state === 'refused') return { state: 'refused', code: admitted.code }
    const archiveName = basename(admitted.canonicalPath)
    const scan = scanSkillBundleZip(admitted.bytes, archiveName)
    if (!scan.ok) return { state: 'refused', code: scan.code }
    const token = issueSourceArchiveToken(
      'skill-bundle',
      {
        rel: archiveName,
        canonicalPath: admitted.canonicalPath,
        sha256: admitted.sha256,
        size: admitted.size,
        mtimeMs: admitted.mtimeMs,
      },
      (freshBytes) => {
        const reScan = scanSkillBundleZip(freshBytes, archiveName)
        return reScan.ok ? reScan.files.map((file) => ({ path: file.path, bytes: file.bytes })) : null
      },
    )
    return {
      state: 'picked',
      dirName: scan.id ?? archiveName.replace(/\.zip$/iu, ''),
      id: scan.id,
      version: scan.version,
      fileCount: scan.files.length,
      skipped: scan.skipped,
      token,
    }
  }
  const scan = scanSkillBundleDir(dirPath, (abs) => admitSourceFile(protectedRoots, abs))
  if (!scan.ok) return { state: 'refused', code: scan.code }
  const token = issueSourceToken('skill-bundle', scan.files.map((file) => ({
    rel: file.rel,
    canonicalPath: file.admission.canonicalPath,
    sha256: file.admission.sha256,
    size: file.admission.size,
    mtimeMs: file.admission.mtimeMs,
  })))
  return {
    state: 'picked',
    dirName: scan.dirName,
    id: scan.id,
    version: scan.version,
    fileCount: scan.files.length,
    skipped: scan.skipped,
    token,
  }
}
