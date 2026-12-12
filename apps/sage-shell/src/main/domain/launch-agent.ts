/**
 * BC-15: macOS opt-in LaunchAgent (`~/Library/LaunchAgents/com.sage.automation.<id>.plist`) generator
 * and atomic user-consented installer/uninstaller.
 *
 * Never installs anything without explicit `userAuthorized === true`. Refuses symlink targets and writes
 * atomically inside `homeDir/Library/LaunchAgents`.
 */
import { execFile } from 'node:child_process'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { AutomationSchedule } from '../../appservice/contracts.js'
import { expandCronCalendarIntervals, type LaunchdCalendarEntry } from '../../base/automation-schedule.js'
import { parseCronExpression } from './automation-cron.js'

const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/u

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export function launchAgentLabel(definitionId: string): string | null {
  const trimmed = definitionId.trim()
  return SAFE_ID_RE.test(trimmed) ? `com.sage.automation.${trimmed}` : null
}

export function launchAgentPlistPath(homeDir: string, definitionId: string): string | null {
  const label = launchAgentLabel(definitionId)
  if (label === null || homeDir.trim() === '' || homeDir.includes('\u0000')) return null
  return join(homeDir, 'Library', 'LaunchAgents', `${label}.plist`)
}

function calendarDictXml(entry: LaunchdCalendarEntry): string {
  const rows: string[] = []
  for (const [k, v] of Object.entries(entry)) {
    if (v !== undefined) rows.push(`    <key>${k}</key>\n    <integer>${String(v)}</integer>`)
  }
  return `  <dict>\n${rows.join('\n')}\n  </dict>`
}

export function buildLaunchAgentPlistXml(input: {
  readonly definitionId: string
  readonly executablePath: string
  readonly args?: readonly string[]
  readonly schedule: AutomationSchedule
}): string | null {
  const label = launchAgentLabel(input.definitionId)
  if (label === null || input.executablePath.trim() === '') return null
  if (input.schedule.kind === 'manual') return null

  const argv = [input.executablePath.trim(), ...(input.args ?? ['--automation-wake', input.definitionId])]
  const argvXml = argv.map((a) => `    <string>${escapeXml(a)}</string>`).join('\n')

  let triggerXml = ''
  if (input.schedule.kind === 'minutes') {
    triggerXml = `  <key>StartInterval</key>\n  <integer>${String(input.schedule.everyMinutes * 60)}</integer>`
  } else if (input.schedule.kind === 'daily') {
    const [hh = '0', mm = '0'] = input.schedule.time.split(':')
    triggerXml = `  <key>StartCalendarInterval</key>\n${calendarDictXml({ Hour: Number(hh), Minute: Number(mm) })}`
  } else if (input.schedule.kind === 'monthly') {
    const [hh = '0', mm = '0'] = input.schedule.time.split(':')
    triggerXml = `  <key>StartCalendarInterval</key>\n${calendarDictXml({ Day: input.schedule.day, Hour: Number(hh), Minute: Number(mm) })}`
  } else if (input.schedule.kind === 'weekly') {
    const [hh = '0', mm = '0'] = input.schedule.time.split(':')
    const dicts = input.schedule.weekdays.map((w) => calendarDictXml({ Weekday: w, Hour: Number(hh), Minute: Number(mm) })).join('\n')
    triggerXml = `  <key>StartCalendarInterval</key>\n  <array>\n${dicts}\n  </array>`
  } else {
    const cron = parseCronExpression(input.schedule.expression)
    if (cron === null) return null
    const intervals = expandCronCalendarIntervals(cron)
    if (intervals === null) return null
    triggerXml = intervals.length === 1
      ? `  <key>StartCalendarInterval</key>\n${calendarDictXml(intervals[0]!)}`
      : `  <key>StartCalendarInterval</key>\n  <array>\n${intervals.map((e) => calendarDictXml(e)).join('\n')}\n  </array>`
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    argvXml,
    '  </array>',
    triggerXml,
    '  <key>RunAtLoad</key>',
    '  <false/>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n')
}

export async function installLaunchAgent(input: {
  readonly homeDir: string
  readonly definitionId: string
  readonly executablePath: string
  readonly schedule: AutomationSchedule
  readonly userAuthorized: boolean
  readonly runLaunchctl?: (args: readonly string[]) => Promise<boolean>
}): Promise<{ readonly ok: true; readonly path: string; readonly label: string } | { readonly ok: false; readonly code: string }> {
  if (input.userAuthorized !== true) {
    return { ok: false, code: 'launch-agent-consent-required' }
  }
  const label = launchAgentLabel(input.definitionId)
  const targetPath = launchAgentPlistPath(input.homeDir, input.definitionId)
  if (label === null || targetPath === null) return { ok: false, code: 'launch-agent-invalid-target' }
  const xml = buildLaunchAgentPlistXml({
    definitionId: input.definitionId,
    executablePath: input.executablePath,
    schedule: input.schedule,
  })
  if (xml === null) return { ok: false, code: 'launch-agent-schedule-unsupported' }

  const dir = dirname(targetPath)
  mkdirSync(dir, { recursive: true, mode: 0o755 })
  let previousXml: string | null = null
  try {
    const existingStat = lstatSync(targetPath)
    if (existingStat.isSymbolicLink()) {
      return { ok: false, code: 'launch-agent-symlink-refused' }
    }
    if (existingStat.isFile()) {
      previousXml = readFileSync(targetPath, 'utf8')
    }
  } catch {
    // Absent target is expected on first install.
  }
  if (previousXml !== null && input.runLaunchctl !== undefined) {
    // Unload existing in-memory launchd job before replacing the plist so edited schedules reload.
    await input.runLaunchctl(['unload', targetPath]).catch(() => false)
  }
  const tmpPath = `${targetPath}.tmp-${String(process.pid)}`
  writeFileSync(tmpPath, xml, { encoding: 'utf8', mode: 0o644 })
  renameSync(tmpPath, targetPath)
  if (input.runLaunchctl !== undefined) {
    const loaded = await input.runLaunchctl(['load', '-w', targetPath]).catch(() => false)
    if (!loaded) {
      if (previousXml !== null) {
        try {
          writeFileSync(tmpPath, previousXml, { encoding: 'utf8', mode: 0o644 })
          renameSync(tmpPath, targetPath)
          await input.runLaunchctl(['load', '-w', targetPath]).catch(() => false)
        } catch { /* best-effort rollback */ }
      } else {
        try { unlinkSync(targetPath) } catch { /* best-effort cleanup */ }
      }
      return { ok: false, code: 'launch-agent-launchctl-failed' }
    }
  }
  return { ok: true, path: targetPath, label }
}

export async function uninstallLaunchAgent(input: {
  readonly homeDir: string
  readonly definitionId: string
  readonly userAuthorized: boolean
  readonly runLaunchctl?: (args: readonly string[]) => Promise<boolean>
}): Promise<{ readonly ok: true } | { readonly ok: false; readonly code: string }> {
  if (input.userAuthorized !== true) {
    return { ok: false, code: 'launch-agent-consent-required' }
  }
  const targetPath = launchAgentPlistPath(input.homeDir, input.definitionId)
  if (targetPath === null) return { ok: false, code: 'launch-agent-invalid-target' }
  try {
    if (lstatSync(targetPath).isSymbolicLink()) {
      return { ok: false, code: 'launch-agent-symlink-refused' }
    }
  } catch {
    return { ok: true }
  }
  if (input.runLaunchctl !== undefined) {
    await input.runLaunchctl(['unload', targetPath]).catch(() => false)
  }
  try {
    unlinkSync(targetPath)
  } catch {
    return { ok: false, code: 'launch-agent-unlink-failed' }
  }
  return { ok: true }
}

export function parseAutomationWakeArgv(argv: readonly string[]): string | null {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--automation-wake') {
      const candidate = argv[i + 1]?.trim() ?? ''
      return SAFE_ID_RE.test(candidate) ? candidate : null
    }
    if (typeof arg === 'string' && arg.startsWith('--automation-wake=')) {
      const candidate = arg.slice('--automation-wake='.length).trim()
      return SAFE_ID_RE.test(candidate) ? candidate : null
    }
  }
  return null
}

export function runSystemLaunchctl(args: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('/bin/launchctl', [...args], { timeout: 5_000 }, (error) => {
      resolve(error === null)
    })
  })
}
