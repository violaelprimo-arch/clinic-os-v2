/**
 * Shared server-timestamp consultation timer utilities.
 * Keeps Doctor Workspace timer aligned with server timestamps across page reloads,
 * and ensures pause/resume intervals are accurately excluded from durationMinutes.
 */

export interface ExamTimerRecord {
  status?: string | null
  startedAt?: string | null
  pausedAt?: string | null
  accumulatedPausedMs?: number | null
}

function parseTimestampMs(value?: string | null): number | null {
  if (!value || typeof value !== 'string') return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function computeActiveExamElapsedMs(
  record: ExamTimerRecord | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!record?.startedAt) return 0
  const startedMs = parseTimestampMs(record.startedAt)
  if (startedMs === null) return 0

  const rawElapsedMs = Math.max(0, nowMs - startedMs)
  const storedPausedMs = Math.max(0, Number(record.accumulatedPausedMs || 0) || 0)
  const currentPauseStartMs =
    record.status === 'paused' ? parseTimestampMs(record.pausedAt) : null
  const currentPausedMs =
    currentPauseStartMs !== null ? Math.max(0, nowMs - currentPauseStartMs) : 0

  return Math.max(0, rawElapsedMs - storedPausedMs - currentPausedMs)
}

export function computeEffectiveExamDurationMinutes(
  record: ExamTimerRecord | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (!record?.startedAt) return null
  const startedMs = parseTimestampMs(record.startedAt)
  if (startedMs === null) return null
  const activeMs = computeActiveExamElapsedMs(record, nowMs)
  return Math.max(1, Math.round(activeMs / 60000))
}

export function formatExamElapsedClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
