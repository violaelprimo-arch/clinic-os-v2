/** Browser calls to the owner's feature switches (server checks the owner). */
export async function ownerFeaturesRequest(body?: Record<string, unknown>) {
  const res = await fetch('/api/owner/features', {
    method: body ? 'PUT' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success !== true) throw new Error(typeof data.error === 'string' ? data.error : '')
  return data as { hiddenFeatures?: string[]; clinics?: number; clinic?: Record<string, unknown> }
}
