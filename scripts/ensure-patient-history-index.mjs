/**
 * Narrow, non-destructive index deployment for Yalla Clinic.
 * Unlike "firebase deploy --only firestore:indexes", this script NEVER deletes
 * unrelated indexes created in the Firebase Console.
 *
 * Requires the GitHub secret FIREBASE_SERVICE_ACCOUNT_JSON with an index-admin
 * credential for project clinic-os-d2d1b. Do not put credentials in source.
 */
import { cert, initializeApp } from 'firebase-admin/app'

const project = 'clinic-os-d2d1b'
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON secret')

const serviceAccount = JSON.parse(raw)
if (serviceAccount.project_id !== project) {
  throw new Error('Firebase service account does not belong to the production clinic project')
}

const app = initializeApp({ credential: cert(serviceAccount), projectId: project })
const credential = app.options.credential
if (!credential) throw new Error('Firebase admin credential unavailable')

const { access_token: token } = await credential.getAccessToken()
const endpoint = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/appointments/indexes`
const listEndpoint = endpoint.replace('/collectionGroups/appointments/', '/collectionGroups/-/')
const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...headers, ...options.headers },
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    // Do not include response bodies or URLs that might contain sensitive data.
    throw new Error(`Firestore index API returned HTTP ${response.status}`)
  }
  return payload
}

async function listIndexes() {
  const indexes = []
  let pageToken = ''
  do {
    const url = new URL(listEndpoint)
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const response = await request(url.toString())
    indexes.push(...(response.indexes ?? []))
    pageToken = response.nextPageToken || ''
  } while (pageToken)
  return indexes
}

function matches(index) {
  const fields = (index.fields ?? []).filter(field => field.fieldPath !== '__name__')
  return typeof index.name === 'string' &&
    index.name.startsWith(`projects/${project}/databases/(default)/collectionGroups/appointments/indexes/`) &&
    index.queryScope === 'COLLECTION' &&
    fields.length === 2 &&
    fields[0].fieldPath === 'clinic_id' &&
    fields[0].order === 'ASCENDING' &&
    fields[1].fieldPath === 'phone' &&
    fields[1].order === 'ASCENDING'
}

let index = (await listIndexes()).find(matches)
if (!index) {
  console.log('Creating the appointments index, without modifying other indexes.')
  await request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queryScope: 'COLLECTION',
      fields: [
        { fieldPath: 'clinic_id', order: 'ASCENDING' },
        { fieldPath: 'phone', order: 'ASCENDING' },
      ],
    }),
  })
}

// Index backfilling can take minutes. Do not publish code until it is READY.
const deadline = Date.now() + 12 * 60_000
while (Date.now() < deadline) {
  index = (await listIndexes()).find(matches)
  if (!index) {
    // The Firestore Admin index list can briefly lag index creation.
    console.log('Waiting for the newly created index to appear...')
    await new Promise(resolve => setTimeout(resolve, 15_000))
    continue
  }
  if (index.state === 'READY') {
    console.log('Appointments clinic_id + phone index is READY.')
    process.exit(0)
  }
  if (index.state === 'NEEDS_REPAIR') throw new Error('Firestore index needs repair')
  console.log('Waiting for Firestore index readiness...')
  await new Promise(resolve => setTimeout(resolve, 15_000))
}
throw new Error('Index is still building; production Worker deployment was stopped safely.')
