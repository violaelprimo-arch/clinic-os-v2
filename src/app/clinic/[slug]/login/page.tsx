import { DoctorLoginClient } from './DoctorLoginClient'
import {
  getClinicMetaFromRoom,
  resolveClinicSlugFromRoom,
} from '@/lib/server/queue-room-client'
import { queryDocumentsByField, readDocument } from '@/lib/server/firebase-rest'

export const dynamic = 'force-dynamic'

export default async function DoctorLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  let heroImage: string | null = null

  try {
    const mappedId = await resolveClinicSlugFromRoom(slug).catch(() => null)
    let clinic = mappedId ? await getClinicMetaFromRoom(mappedId).catch(() => null) : null
    if (!clinic) {
      const found = await queryDocumentsByField('clinics', 'slug', slug, 1).catch(() => [])
      clinic =
        found[0] ||
        (/^[a-zA-Z0-9_-]{1,128}$/.test(slug)
          ? await readDocument(`clinics/${slug}`).catch(() => null)
          : null)
    }
    if (typeof clinic?.heroImage === 'string' && clinic.heroImage.trim()) {
      heroImage = clinic.heroImage.trim()
    }
  } catch {
    heroImage = null
  }

  return <DoctorLoginClient slug={slug} initialHeroImage={heroImage} />
}
