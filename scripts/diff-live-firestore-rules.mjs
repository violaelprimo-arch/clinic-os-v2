/**
 * Prints the diff between the Firestore rules currently released in
 * production and firestore.rules in the working tree. Read-only.
 * Uses GOOGLE_APPLICATION_CREDENTIALS (service account file). Never prints it.
 * --expect-match exits 1 if they differ.
 */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { cert, initializeApp } from 'firebase-admin/app'

const project = process.env.FIREBASE_PROJECT || 'clinic-os-d2d1b'
const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS
if (!saPath) throw new Error('GOOGLE_APPLICATION_CREDENTIALS is not set')
const serviceAccount = JSON.parse(readFileSync(saPath, 'utf8'))
if (serviceAccount.project_id !== project) throw new Error('Service account does not belong to the production project')

console.log(`Using service account: ${serviceAccount.client_email}`)
const app = initializeApp({ credential: cert(serviceAccount), projectId: project })
const { access_token: token } = await app.options.credential.getAccessToken()
const api = 'https://firebaserules.googleapis.com/v1'
async function get(path) {
  const res = await fetch(`${api}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) {
    // Google error bodies carry only a status and reason (e.g. PERMISSION_DENIED,
    // SERVICE_DISABLED), never rule content or patient data.
    const body = await res.json().catch(() => ({}))
    const reason = (body.error?.details ?? []).map(d => d.reason).filter(Boolean).join(',')
    throw new Error(`Firebase Rules API returned HTTP ${res.status} ${body.error?.status ?? ''} ${reason} for ${path.split('/').slice(-2).join('/')}`)
  }
  return res.json()
}

const release = await get(`projects/${project}/releases/cloud.firestore`)
const ruleset = await get(release.rulesetName)
const live = (ruleset.source?.files ?? []).map(f => f.content).join('\n')
const local = readFileSync('firestore.rules', 'utf8')

console.log(`Live ruleset: ${release.rulesetName} (updated ${release.updateTime})`)
if (live.trim() === local.trim()) {
  console.log('Live rules match firestore.rules on this commit.')
  process.exit(0)
}
const dir = mkdtempSync(join(tmpdir(), 'rules-'))
writeFileSync(join(dir, 'live.rules'), live)
writeFileSync(join(dir, 'repo.rules'), local)
try {
  execFileSync('diff', ['-u', join(dir, 'live.rules'), join(dir, 'repo.rules')], { stdio: 'inherit' })
} catch { /* diff exits 1 when files differ */ }
if (process.argv.includes('--expect-match')) {
  console.error('Live rules do not match this commit.')
  process.exit(1)
}
