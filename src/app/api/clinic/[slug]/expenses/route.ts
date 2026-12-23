import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { matchesBranchFilter, resolveExpenseDateYmd } from '@/lib/financial-reporting'
import { FirestoreQuotaError } from '@/lib/server/firebase-rest'
import {
  cancelExpenseServer,
  createExpenseServer,
  listExpensesServer,
  updateExpenseServer,
} from '@/lib/server/erp-store'
import { withIdempotency } from '@/lib/server/idempotency'
import { publicErrorMessage } from '@/lib/server/public-error'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

    if (!isClinicFeatureEnabled(staff.clinic, 'expenses') && !isClinicFeatureEnabled(staff.clinic, 'finance')) {
      return NextResponse.json({ error: 'قسم المصروفات غير مفعل لهذه العيادة' }, { status: 403, headers: noStore })
    }
    if (!staff.access.canViewFinancials) {
      return NextResponse.json({ error: 'غير مصرح لهذا الحساب بالاطلاع على الحسابات' }, { status: 403, headers: noStore })
    }

    const expenses = await listExpensesServer(staff.clinicId)
    const { searchParams } = new URL(req.url)
    const fromDate = searchParams.get('from') || ''
    const toDate = searchParams.get('to') || ''
    const requestedBranchId = searchParams.get('branchId') || ''
    const branchId =
      (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
        ? String(staff.user.branchId)
        : requestedBranchId
    const category = searchParams.get('category') || ''
    const department = searchParams.get('department') || ''
    const includeCancelled = searchParams.get('includeCancelled') === 'true'

    const filtered = expenses.filter((e) => {
      if (!includeCancelled && e.status === 'cancelled') return false
      const expDate = resolveExpenseDateYmd(e)
      if (fromDate && expDate && expDate < fromDate) return false
      if (toDate && expDate && expDate > toDate) return false
      if (!matchesBranchFilter(e.branchId, branchId)) return false
      if (category && category !== 'all' && e.category !== category) return false
      if (department && department !== 'all' && e.department !== department) return false
      return true
    })

    return NextResponse.json({ success: true, expenses: filtered }, { headers: noStore })
  } catch (err: any) {
    console.error('Expenses GET error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json(
      { error: status === 503 ? 'قاعدة البيانات مزدحمة مؤقتاً' : 'تعذر تحميل المصروفات' },
      { status, headers: noStore },
    )
  }
}

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'طلب غير مصرح' }, { status: 403, headers: noStore })
  }

  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  if (!isClinicFeatureEnabled(staff.clinic, 'expenses') && !isClinicFeatureEnabled(staff.clinic, 'finance')) {
    return NextResponse.json({ error: 'قسم المصروفات غير مفعل لهذه العيادة' }, { status: 403, headers: noStore })
  }
  if (!staff.access.canViewFinancials) {
    return NextResponse.json({ error: 'غير مصرح لهذا الحساب بتسجيل مصروفات' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const effectiveBranchId =
    (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
      ? String(staff.user.branchId)
      : body.branchId || 'main'

  try {
    const actor = String(staff.user.email || staff.user.username || staff.user.role)
    const expense = await createExpenseServer({
      clinicId: staff.clinicId,
      branchId: effectiveBranchId,
      branchName: body.branchName || '',
      department: body.department || 'clinic',
      description: body.description,
      amount: Number(body.amount),
      category: body.category || 'other',
      expenseDate: body.expenseDate,
      paymentMethod: body.paymentMethod || 'cash',
      isPaid: body.isPaid !== false,
      paidDate: body.paidDate ? String(body.paidDate) : undefined,
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
      notes: body.notes,
      receiptUrl: body.receiptUrl,
      recordedBy: actor,
      recordedByRole: String(staff.user.role),
    })
    return NextResponse.json({ success: true, expense }, { headers: noStore })
  } catch (err: any) {
    const status = err instanceof FirestoreQuotaError ? 503 : 400
    return NextResponse.json({ error: publicErrorMessage(err, 'تعذر تسجيل المصروف') }, { status, headers: noStore })
  }
}

async function handlePATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'طلب غير مصرح' }, { status: 403, headers: noStore })
  }

  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'تعديل أو إلغاء المصروفات متاح للطبيب فقط' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const actor = String(staff.user.email || staff.user.username || 'doctor')

  try {
    if (body.action === 'cancel') {
      const expense = await cancelExpenseServer({
        clinicId: staff.clinicId,
        expenseId: String(body.expenseId || ''),
        cancelledBy: actor,
        reason: body.reason,
      })
      return NextResponse.json({ success: true, expense }, { headers: noStore })
    }

    const expense = await updateExpenseServer({
      clinicId: staff.clinicId,
      expenseId: String(body.expenseId || ''),
      editedBy: actor,
      description: body.description,
      amount: body.amount !== undefined ? Number(body.amount) : undefined,
      category: body.category,
      expenseDate: body.expenseDate,
      isPaid: body.isPaid !== undefined ? Boolean(body.isPaid) : undefined,
      paidDate: body.paidDate ? String(body.paidDate) : undefined,
      paymentMethod: body.paymentMethod,
      notes: body.notes,
    })
    return NextResponse.json({ success: true, expense }, { headers: noStore })
  } catch (err: any) {
    const status = err instanceof FirestoreQuotaError ? 503 : 400
    return NextResponse.json({ error: publicErrorMessage(err, 'تعذر تحديث المصروف') }, { status, headers: noStore })
  }
}

export const POST = withIdempotency('expenses:POST', handlePOST)

export const PATCH = withIdempotency('expenses:PATCH', handlePATCH)
