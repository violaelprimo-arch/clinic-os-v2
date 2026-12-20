import { NextRequest, NextResponse } from 'next/server'
import { ApiError, readJson, requireOwner } from '@/lib/server/owner-access'
import { readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { onInviteePaymentChanged } from '@/lib/server/referral-service'
import { referralFailure } from '@/lib/server/referral-http'

export const dynamic = 'force-dynamic'
const METHODS = new Set(['instapay', 'vodafone_cash', 'cash', 'bank_transfer', 'other'])

/**
 * Owner records or cancels a clinic subscription payment. Done on the server
 * so a referral invite is confirmed (or un-confirmed on refund) in the same
 * step, never from the browser.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ clinicId: string }> }) {
  try {
    await requireOwner(request)
    const { clinicId } = await params
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) throw new ApiError(400, 'INVALID_CLINIC', 'العيادة غير صحيحة.')
    const clinic = await readDocument(`clinics/${clinicId}`)
    if (!clinic) throw new ApiError(404, 'NOT_FOUND', 'العيادة مش موجودة.')
    const body = (await readJson(request, 4096)) as Record<string, unknown>
    const now = new Date().toISOString()
    let patch: Record<string, unknown>
    if (body?.action === 'settle') {
      const amount = Number(body.amount)
      const price = Number(body.price)
      const method = String(body.method || '')
      const paidAt = String(body.paidAt || '')
      if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000 || !Number.isFinite(price) || price < 0 ||
          !METHODS.has(method) || !/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) {
        throw new ApiError(400, 'INVALID_PAYMENT', 'راجع بيانات السداد.')
      }
      const full = amount >= price
      patch = {
        isPaid: full, paidAmount: amount, paymentStatus: full ? 'paid' : amount > 0 ? 'partial' : 'unpaid',
        paymentMethod: method, paidAt, paymentNotes: String(body.notes || '').trim().slice(0, 500), updatedAt: now,
        ...(full ? { isTrial: false } : {}),
      }
    } else if (body?.action === 'reset') {
      patch = { isPaid: false, paidAmount: 0, paymentStatus: 'unpaid', paymentMethod: '', paidAt: '', paymentNotes: '', updatedAt: now }
    } else if (body?.action === 'toggle') {
      const paid = body.paid === true
      const price = Math.max(0, Number(body.price) || 0)
      patch = { isPaid: paid, paidAmount: paid ? price : 0, paymentStatus: paid ? 'paid' : 'unpaid', updatedAt: now, ...(paid ? { isTrial: false } : {}) }
    } else {
      throw new ApiError(400, 'UNKNOWN_ACTION', 'طلب غير معروف.')
    }
    await writeDocument(`clinics/${clinicId}`, patch, true)
    // Referral confirmation / refund follow the payment; failures never undo the payment itself.
    await onInviteePaymentChanged(clinicId, patch.paymentStatus === 'paid').catch((e) =>
      console.warn('referral payment hook failed', e instanceof Error ? e.message : 'UNKNOWN'))
    return NextResponse.json({ success: true, clinic: patch }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return referralFailure(error)
  }
}
