import { DECEMBER_PLANS, freezeClinic } from '@/lib/plans-december'
import { commitDocumentPatches, listCollectionDocuments, readDocument } from './firebase-rest'

const MARKER = 'platform_releases/plans_2026_12'
let finished = false

type Doc = Record<string, any>
const monthlyOf = (plan: Doc) => Number(plan.priceMonthly || plan.price) || 0

/**
 * Puts the approved prices and features on the owner's three existing plans
 * (names, icons and colors stay) and shows the plans on the home page. Clinics
 * already on them keep working exactly as before. Everything is one atomic
 * write per batch and the marker goes with the plans, so it runs once.
 */
export async function releaseDecemberPlans(): Promise<{ done: boolean; plans?: number; clinics?: number; reason?: string }> {
  if (finished) return { done: false, reason: 'ALREADY_DONE' }
  if (await readDocument(MARKER)) {
    finished = true
    return { done: false, reason: 'ALREADY_DONE' }
  }
  const packages = await listCollectionDocuments('packages', 100) as Doc[]
  const matches = DECEMBER_PLANS.map((release) => ({ release, found: packages.filter((p) => monthlyOf(p) === release.monthly) }))
  // Never guess: the three plans must be there, each exactly once.
  if (matches.some((m) => m.found.length !== 1)) return { done: false, reason: 'PLANS_NOT_MATCHED' }

  const now = new Date().toISOString()
  const landing = await readDocument('site_settings/landing_page') as Doc | null
  const clinics = await listCollectionDocuments('clinics', 10000) as Doc[]
  const frozen = clinics.flatMap((clinic) => {
    const match = matches.find(({ found }) => clinic.packageId === found[0].id || clinic.packageName === found[0].name)
    const data = match && freezeClinic(clinic, match.found[0], { ...match.found[0], ...match.release.doc })
    return data ? [{ path: `clinics/${clinic.id}`, data: { ...data, updatedAt: now } }] : []
  })
  for (let i = 0; i < frozen.length; i += 200) await commitDocumentPatches(frozen.slice(i, i + 200))

  await commitDocumentPatches([
    ...matches.map(({ release, found }) => ({ path: `packages/${found[0].id}`, data: { ...release.doc, updatedAt: now } })),
    ...(landing ? [{ path: 'site_settings/landing_page', data: { visibility: { ...(landing.visibility || {}), showPricing: true } } }] : []),
    {
      path: MARKER,
      upsert: true,
      data: {
        releasedAt: now,
        clinicsKept: frozen.length,
        previousPlans: matches.map(({ found }) => found[0]),
      },
    },
  ])
  finished = true
  return { done: true, plans: matches.length, clinics: frozen.length }
}
