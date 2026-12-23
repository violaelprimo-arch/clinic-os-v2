import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/server/owner-access'
import { createDocument, queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import {
  allocateOrGetClinicPatientServer,
  createExpenseServer,
  createLabOrderServer,
  createPurchaseServer,
  upsertInventoryItemServer,
} from '@/lib/server/erp-store'
import { publicErrorMessage } from '@/lib/server/public-error'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  // Seeds fake ERP rows (expenses, purchases, stock) into a clinic. Never on
  // production data: fake numbers would mix into a real clinic's accounts.
  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEMO_SEED !== '1') {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
  }
  try {
    const isDev = process.env.NODE_ENV !== 'production'
    if (!isDev) {
      try {
        await requireOwner(req)
      } catch {
        return NextResponse.json({ error: 'غير مصرح — يتطلب صلاحية مالك المنصة' }, { status: 401 })
      }
    }

    const body = await req.json().catch(() => ({}))
    const slug = String(body.slug || 'yalla-demo').trim()

    const found = await queryDocumentsByField('clinics', 'slug', slug, 1).catch(() => [])
    const clinic = found[0] || (await readDocument(`clinics/${slug}`).catch(() => null))
    if (!clinic) {
      return NextResponse.json({ error: `العيادة ${slug} غير موجودة` }, { status: 404 })
    }

    const clinicId = clinic.id
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())

    // Enable ERP preview flags non-destructively on the target demo clinic
    await writeDocument(
      `clinics/${clinicId}`,
      {
        expensesEnabled: true,
        inventoryEnabled: true,
        purchasesEnabled: true,
        labEnabled: true,
        labBookingEnabled: true,
        dualTvEnabled: true,
        patientPrivacyControlsEnabled: true,
        showPatientCodeInBooking: true,
        packagePermissions: {
          ...(clinic.packagePermissions || {}),
          allowExpenses: true,
          allowInventory: true,
          allowPurchases: true,
          allowLab: true,
          allowLabBooking: true,
          allowDualTv: true,
          allowPatientPrivacyControls: true,
          showPatientCodeInBooking: true,
        },
      },
      true,
    )

    // Seed sample inventory items
    const cbcKit = await upsertInventoryItemServer({
      clinicId,
      name: 'كيت تحليل صورة دم كاملة CBC',
      internalCode: 'LAB-CBC-01',
      category: 'كواشف المعمل',
      unit: 'pack',
      quantity: 25,
      minQuantity: 5,
      lastPurchasePrice: 120,
      expiryDate: '2027-08-01',
    })

    const gloves = await upsertInventoryItemServer({
      clinicId,
      name: 'قفازات فحص طبي (علبة 100)',
      internalCode: 'SUP-GLV-100',
      category: 'مستلزمات طبية',
      unit: 'box',
      quantity: 18,
      minQuantity: 5,
      lastPurchasePrice: 95,
      expiryDate: '2027-12-01',
    })

    // Seed sample purchase (paid -> creates linked expense automatically)
    const purchaseResult = await createPurchaseServer({
      clinicId,
      supplierName: 'المتحدة للمستلزمات الطبية',
      paymentStatus: 'paid',
      paymentMethod: 'bank_transfer',
      received: true,
      createdBy: 'seed-preview',
      createdByRole: 'owner',
      items: [
        {
          itemId: cbcKit.id,
          itemName: cbcKit.name,
          quantity: 5,
          unit: 'pack',
          unitPrice: 120,
          expiryDate: '2027-08-01',
        },
      ],
    })

    // Seed operational expense
    const expense = await createExpenseServer({
      clinicId,
      description: 'صيانة وتجهيز أجهزة العيادة الشهرية',
      category: 'maintenance',
      amount: 850,
      paymentMethod: 'cash',
      expenseDate: today,
      recordedBy: 'منشئ بيانات المعاينة',
      recordedByRole: 'owner',
    })

    // Seed sample Lab test definition
    const labTestId = await createDocument('clinic_lab_tests', {
      clinicId,
      name: 'صورة دم كاملة (CBC)',
      code: 'CBC',
      category: 'أمراض الدم',
      price: 250,
      sampleType: 'دم كامل (EDTA)',
      estimatedDuration: '45 دقيقة',
      prepInstructions: 'لا يشترط الصيام',
      active: true,
      createdAt: new Date().toISOString(),
    })

    // Seed permanent patient + sample lab order
    const patient = await allocateOrGetClinicPatientServer({
      clinicId,
      name: 'نور الدين محمود',
      phone: '01099112233',
      age: 34,
      gender: 'ذكر',
    })

    const labOrder = await createLabOrderServer({
      clinicId,
      patientId: patient.id,
      patientName: patient.name,
      patientPhone: patient.phone,
      tests: [{ testId: labTestId, testName: 'صورة دم كاملة (CBC)', testCode: 'CBC', price: 250 }],
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      requestedBy: 'owner',
      orderDate: today,
      assignLabQueue: true,
    })

    return NextResponse.json({
      success: true,
      clinicId,
      slug,
      seeded: {
        inventoryIds: [cbcKit.id, gloves.id],
        purchaseId: purchaseResult.purchase.id,
        expenseId: expense.id,
        labTestId,
        patientCode: patient.patientCode,
        labOrderId: labOrder.id,
      },
    })
  } catch (err: any) {
    return NextResponse.json({ error: publicErrorMessage(err, 'فشل إنشاء بيانات المعاينة') }, { status: 500 })
  }
}
