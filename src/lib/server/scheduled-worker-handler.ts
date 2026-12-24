if (typeof window !== 'undefined') {
  throw new Error('SERVER_ONLY_MODULE: scheduled-worker-handler cannot be imported in client-side bundles')
}

import { runReferralSweep } from './referral-service'
import {
  runMedicineSync,
  getCairoHour,
  getCairoDateString
} from './medicine-sync-service'
import { readDocument } from './firebase-rest'
import { processPendingPushOutbox } from './push-outbox'
import { drainPendingWhatsAppJobs } from './whatsapp-scheduler'
import { releaseDecemberPlans } from './plans-release'
import { drainDoctorCampaigns } from './doctor-campaigns'

export interface ScheduledEventResult {
  success?: boolean
  skipped?: boolean
  reason?: string
  cairoHour?: number
  cairoDate?: string
  attempt?: number
  error?: string
  addedCount?: number
  priceChangedCount?: number
}

/**
 * Execute Scheduled Medicine Synchronization with:
 * 1. Africa/Cairo timezone & DST sensitivity (morning 05:00 - 07:00 window).
 * 2. Idempotency: skip if already successfully completed today.
 * 3. Permissive completion: allow execution if previous run today failed.
 * 4. Exponential backoff retry (up to 3 attempts).
 */
export async function handleScheduledEvent(
  event: any,
  env: any = {},
  ctx: any = null
): Promise<ScheduledEventResult> {
  const eventTime = new Date(event?.scheduledTime || Date.now())
  const cronExpr = event?.cron || 'manual'
  console.log(`[Worker Scheduled] Triggered at ${eventTime.toISOString()} for cron: "${cronExpr}"`)

  // Ensure Cloudflare Worker env bindings are accessible to process.env
  if (env && typeof env === 'object') {
    for (const [key, val] of Object.entries(env)) {
      if (typeof val === 'string' && !process.env[key]) {
        process.env[key] = val
      }
    }
  }

  // Recurring cron triggers drain pending push notifications and scheduled WhatsApp messages
  const isRetryTrigger = cronExpr === '*/15 * * * *' || cronExpr === '*/5 * * * *'
  if (isRetryTrigger) {
    try {
      const push = await processPendingPushOutbox(15)
      if (push.processed > 0) {
        console.log('[Worker Scheduled] Push retry:', push)
      }
    } catch (error) {
      console.warn('[Worker Scheduled] Push retry unavailable:',
        error instanceof Error ? error.message : 'UNKNOWN')
    }

    try {
      const wa = await drainPendingWhatsAppJobs(20)
      if (wa.processed > 0) {
        console.log('[Worker Scheduled] WhatsApp jobs drained:', wa)
      }
    } catch (error) {
      console.warn('[Worker Scheduled] WhatsApp job draining unavailable:',
        error instanceof Error ? error.message : 'UNKNOWN')
    }

    // Owner marketing campaigns to doctors keep sending after the owner closes the page.
    if (cronExpr === '*/5 * * * *') {
      try {
        const campaigns = await drainDoctorCampaigns()
        const sent = campaigns.reduce((n, r) => n + r.sent, 0)
        if (sent > 0) console.log('[Worker Scheduled] Doctor campaigns:', { campaigns: campaigns.length, sent })
      } catch (error) {
        console.warn('[Worker Scheduled] Doctor campaigns unavailable:',
          error instanceof Error ? error.message : 'UNKNOWN')
      }
    }
  }

  // One-time release of the December 2026 plans; does nothing once it is done.
  if (cronExpr === '*/5 * * * *') {
    try {
      const release = await releaseDecemberPlans()
      if (release.done) console.log('[Worker Scheduled] Plans released:', release)
    } catch (error) {
      console.warn('[Worker Scheduled] Plans release unavailable:', error instanceof Error ? error.message : 'UNKNOWN')
    }
  }

  // Referral confirmations (patient counts), expired trials and reward VIP months; self-throttled to hourly.
  if (cronExpr === '*/15 * * * *') {
    try {
      const sweep = await runReferralSweep()
      if (!('skipped' in sweep)) console.log('[Worker Scheduled] Referral sweep:', sweep)
    } catch (error) {
      console.warn('[Worker Scheduled] Referral sweep unavailable:', error instanceof Error ? error.message : 'UNKNOWN')
    }
  }

  const cairoHour = getCairoHour(eventTime)
  const cairoDate = getCairoDateString(eventTime)

  // Daily triggers fire at 03:00/04:00 UTC; exactly one maps to
  // 06:00 Africa/Cairo after applying daylight-saving time.
  // An independent retry trigger heals transient source failures
  // and missed original schedules without needing a browser tab.
  if (!isRetryTrigger && cairoHour !== 6) {
    return { skipped: true, reason: 'NOT_0600_CAIRO', cairoHour, cairoDate }
  }

  let metadata: any = null
  try {
    metadata = await readDocument('sync_metadata/market_prices')
  } catch (err) {
    // Fail closed instead of overwriting data on uncertain connectivity.
    console.error('[Worker Scheduled] Unable to read authoritative sync metadata', err)
    return { success: false, reason: 'SYNC_METADATA_UNAVAILABLE', cairoDate }
  }
  const hasPartialCheckpoint = metadata?.lastAttemptStatus === 'PARTIAL' && Boolean(metadata?.checkpoint)
  const isFifteenMinutePoll = cronExpr === '*/15 * * * *'
  const isCompletedToday = metadata?.pipelineVersion === 2 && metadata?.lastSuccessDate === cairoDate && metadata?.lastAttemptStatus === 'COMPLETED'

  if (!isRetryTrigger && isCompletedToday) {
    return { skipped: true, reason: 'ALREADY_COMPLETED_TODAY', cairoDate }
  }
  if (cronExpr === '*/5 * * * *' && isCompletedToday && !hasPartialCheckpoint) {
    return { skipped: true, reason: 'ALREADY_COMPLETED_TODAY', cairoDate }
  }
  if (isRetryTrigger && !hasPartialCheckpoint && !isFifteenMinutePoll && metadata?.lastAttemptTimestamp) {
    const elapsed = eventTime.getTime() - Date.parse(String(metadata.lastAttemptTimestamp))
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 12 * 60 * 1000) {
      return { skipped: true, reason: 'RECENT_ATTEMPT_IN_PROGRESS', cairoDate }
    }
  }

  // 3. Retry loop with Exponential Backoff
  const MAX_ATTEMPTS = 3
  let lastError: any = null

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      console.log(`[Worker Scheduled] Starting medicine sync attempt ${attempt}/${MAX_ATTEMPTS} for ${cairoDate}...`)
      const result = await runMedicineSync({
        triggeredBy: 'cron',
        pages: isCompletedToday && !hasPartialCheckpoint ? 1 : 6
      })

      if (result.status === 'COMPLETED') {
        console.log(`[Worker Scheduled] Medicine sync completed successfully on attempt ${attempt}: +${result.addedCount} new, ${result.priceChangedCount} updated.`)
        return { success: true, attempt, ...result }
      }

      if (result.status === 'PARTIAL') return { success: true, attempt, ...result }

      if (result.status === 'ALREADY_RUNNING') {
        console.log(`[Worker Scheduled] Sync already in progress by another worker. Exiting cleanly.`)
        return { success: true, attempt, ...result }
      }

      // If FAILED, record and prepare retry
      lastError = new Error(result.message || 'Sync failed')
      console.warn(`[Worker Scheduled] Attempt ${attempt} failed: ${result.message}`)
    } catch (err) {
      lastError = err
      console.error(`[Worker Scheduled] Exception in attempt ${attempt}:`, err)
    }

    if (attempt < MAX_ATTEMPTS) {
      const backoffMs = attempt * 2000
      console.log(`[Worker Scheduled] Waiting ${backoffMs}ms before attempt ${attempt + 1}...`)
      await new Promise((r) => setTimeout(r, backoffMs))
    }
  }

  console.error(`[Worker Scheduled] All ${MAX_ATTEMPTS} attempts failed for ${cairoDate}. Last error:`, lastError)
  return {
    success: false,
    cairoDate,
    error: lastError ? String(lastError.message || lastError) : 'Unknown failure'
  }
}
