// tests/clinic-erp-system.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

import fs from 'node:fs'
import path from 'node:path'

import {
  calculateFinancialSummary,
  autocompleteInventoryItems,
  getInventoryAlerts,
  normalizePatientPrivacySettings,
  redactPatientForStaff,
  buildVoiceAnnouncementText,
  normalizeSearchText,
} from '../src/lib/clinic-erp.ts'

import { isClinicFeatureEnabled } from '../src/lib/feature-flags.ts'
import { imageLimitMB, MAX_IMAGE_SIZE_BYTES } from '../src/lib/profilePhoto.ts'

import {
  createInMemoryErpStore,
  setErpStoreForTesting,
  allocateOrGetClinicPatientServer,
  createExpenseServer,
  updateExpenseServer,
  cancelExpenseServer,
  listExpensesServer,
  upsertInventoryItemServer,
  createPurchaseServer,
  reversePurchaseServer,
  createLabOrderServer,
  transitionLabOrderServer,
} from '../src/lib/server/erp-store.ts'

test('1. Feature permissions: Lab & Inventory default disabled until Owner enables them', () => {
  const defaultClinic = { id: 'c1', allowFinance: true }
  assert.equal(isClinicFeatureEnabled(defaultClinic, 'lab'), false)
  assert.equal(isClinicFeatureEnabled(defaultClinic, 'labBooking'), false)
  assert.equal(isClinicFeatureEnabled(defaultClinic, 'dualTvScreen'), false)
  assert.equal(isClinicFeatureEnabled(defaultClinic, 'inventory'), false)
  assert.equal(isClinicFeatureEnabled(defaultClinic, 'purchases'), false)
  assert.equal(isClinicFeatureEnabled(defaultClinic, 'expenses'), true)

  const enabledClinic = {
    id: 'c2',
    labEnabled: true,
    labBookingEnabled: true,
    dualTvEnabled: true,
    inventoryEnabled: true,
    purchasesEnabled: true,
  }
  assert.equal(isClinicFeatureEnabled(enabledClinic, 'lab'), true)
  assert.equal(isClinicFeatureEnabled(enabledClinic, 'labBooking'), true)
  assert.equal(isClinicFeatureEnabled(enabledClinic, 'dualTvScreen'), true)
  assert.equal(isClinicFeatureEnabled(enabledClinic, 'inventory'), true)
  assert.equal(isClinicFeatureEnabled(enabledClinic, 'purchases'), true)
})

test('2. Permanent numeric patientCode: monotonic, reused for repeat bookings, never reused after archive', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const p1 = await allocateOrGetClinicPatientServer({
      clinicId: 'clinic-a',
      name: 'أحمد محمد علي',
      phone: '01012345678',
    })
    assert.equal(p1.patientCode, '10001')

    // Repeat booking by same phone+name reuses code
    const p1Again = await allocateOrGetClinicPatientServer({
      clinicId: 'clinic-a',
      name: 'احمد محمد علي',
      phone: '01012345678',
    })
    assert.equal(p1Again.patientCode, '10001')

    // Second patient gets 10002
    const p2 = await allocateOrGetClinicPatientServer({
      clinicId: 'clinic-a',
      name: 'سارة حسن',
      phone: '01099887766',
    })
    assert.equal(p2.patientCode, '10002')

    // Archive p2 and create p3 -> p3 must get 10003, never 10002
    const p2Doc = store.docs.get(`clinic_patients/${p2.id}`)
    store.docs.set(`clinic_patients/${p2.id}`, { ...p2Doc, archived: true })
    const p3 = await allocateOrGetClinicPatientServer({
      clinicId: 'clinic-a',
      name: 'محمود خالد',
      phone: '01122334455',
    })
    assert.equal(p3.patientCode, '10003')

    // Different clinic has its own independent counter starting at 10001
    const otherClinicPatient = await allocateOrGetClinicPatientServer({
      clinicId: 'clinic-b',
      name: 'يوسف طارق',
      phone: '01012345678',
    })
    assert.equal(otherClinicPatient.patientCode, '10001')
  } finally {
    setErpStoreForTesting(null)
  }
})

test('3. Assistant Patient Privacy redaction & Arabic search normalization', () => {
  assert.equal(normalizeSearchText('أَحْمَد إِبْرَاهِيم'), normalizeSearchText('احمد ابراهيم'))

  const privacy = normalizePatientPrivacySettings({
    showPatientName: false,
    showPatientPhone: false,
    showPatientCode: false,
    allowOpenMedicalFile: false,
  })
  const patient = {
    id: 'p1',
    name: 'فاطمة الزهراء',
    phone: '01012345678',
    patientCode: '10005',
    queueNumber: 7,
  }

  const redactedForAssistant = redactPatientForStaff(patient, 'assistant', privacy)
  assert.equal(redactedForAssistant.name, 'مريض #7')
  assert.equal(redactedForAssistant.phone, '••• مخفي •••')
  assert.equal(redactedForAssistant.patientCode, '••••')

  const visibleForDoctor = redactPatientForStaff(patient, 'doctor', privacy)
  assert.equal(visibleForDoctor.name, 'فاطمة الزهراء')
  assert.equal(visibleForDoctor.phone, '01012345678')
  assert.equal(visibleForDoctor.patientCode, '10005')
})

test('4. Expenses CRUD, editHistory, accounting cancel & Financial Summary (no double counting)', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const exp1 = await createExpenseServer({
      clinicId: 'c-fin',
      description: 'فاتورة كهرباء العيادة',
      category: 'utilities',
      amount: 1200,
      paymentMethod: 'cash',
      expenseDate: '2026-12-01',
      recordedBy: 'د. أحمد',
      recordedByRole: 'doctor',
    })
    assert.equal(exp1.amount, 1200)
    assert.equal(exp1.status, 'active')

    const updated = await updateExpenseServer({
      clinicId: 'c-fin',
      expenseId: exp1.id,
      amount: 1500,
      notes: 'تعديل القراءة',
      editedBy: 'د. أحمد',
    })
    assert.equal(updated.amount, 1500)
    assert.equal(updated.editHistory.length, 1)

    const exp2 = await createExpenseServer({
      clinicId: 'c-fin',
      description: 'مصروف ملغى',
      category: 'other',
      amount: 500,
      paymentMethod: 'cash',
      expenseDate: '2026-12-01',
      recordedBy: 'د. أحمد',
      recordedByRole: 'doctor',
    })
    await cancelExpenseServer({
      clinicId: 'c-fin',
      expenseId: exp2.id,
      cancelledBy: 'د. أحمد',
      reason: 'إدخال مكرر',
    })

    const allExpenses = await listExpensesServer('c-fin')
    assert.equal(allExpenses.length, 2)

    const summary = calculateFinancialSummary({
      clinicCollected: 10000,
      labCollected: 2500,
      expenses: allExpenses,
      inventoryConsumptionCost: 600,
      hasReliableCostRules: true,
    })

    assert.equal(summary.totalRevenueCollected, 12500)
    assert.equal(summary.totalCashOutflows, 1500) // Cancelled exp2 excluded
    assert.equal(summary.netCashFlow, 11000)
    assert.equal(summary.accountingProfit, 10400)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('5. Inventory autocomplete, Purchase paid vs on_credit linking, and Purchase reversal', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const item = await upsertInventoryItemServer({
      clinicId: 'c-inv',
      name: 'محلول سكر 500 مل',
      internalCode: 'GLU-500',
      category: 'كواشف المعمل',
      unit: 'ml',
      quantity: 100,
      minQuantity: 50,
      lastPurchasePrice: 2,
      expiryDate: '2027-06-01',
    })

    const matches = autocompleteInventoryItems([item], 'محلول سكر')
    assert.equal(matches.length, 1)
    assert.equal(matches[0].id, item.id)

    // Paid purchase creates linked expense
    const paidResult = await createPurchaseServer({
      clinicId: 'c-inv',
      supplierName: 'شركة النيل',
      paymentStatus: 'paid',
      paymentMethod: 'bank_transfer',
      received: true,
      createdBy: 'د. أحمد',
      items: [
        {
          itemId: item.id,
          itemName: item.name,
          quantity: 50,
          unit: 'ml',
          unitPrice: 4,
          expiryDate: '2027-06-01',
        },
      ],
    })
    assert.equal(paidResult.purchase.totalAmount, 200)
    assert.ok(paidResult.purchase.expenseId)

    const expensesAfterPaid = await listExpensesServer('c-inv')
    assert.equal(expensesAfterPaid.filter((e) => e.status === 'active').length, 1)

    // Credit purchase does NOT create expense
    const creditResult = await createPurchaseServer({
      clinicId: 'c-inv',
      supplierName: 'شركة النيل',
      paymentStatus: 'on_credit',
      paymentMethod: 'credit',
      received: true,
      createdBy: 'د. أحمد',
      items: [
        {
          itemId: item.id,
          itemName: item.name,
          quantity: 30,
          unit: 'ml',
          unitPrice: 4,
        },
      ],
    })
    assert.equal(creditResult.purchase.expenseId || '', '')

    // Reversing paid purchase decrements stock and cancels linked expense
    await reversePurchaseServer({
      clinicId: 'c-inv',
      purchaseId: paidResult.purchase.id,
      cancelledBy: 'د. أحمد',
      reason: 'مرتجع للمورد',
    })

    const updatedItem = await store.readDoc(`clinic_inventory_items/${item.id}`)
    assert.equal(updatedItem.quantity, 130) // 100 + 50 + 30 - 50
    const expensesAfterReverse = await listExpensesServer('c-inv')
    assert.equal(expensesAfterReverse.filter((e) => e.status === 'active').length, 0)

    const alerts = getInventoryAlerts([{ ...updatedItem, quantity: 10, minQuantity: 50 }], '2026-12-01')
    assert.equal(alerts.filter((a) => a.type === 'low_stock').length, 1)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('6. Lab Order transitions, single supply deduction guard, expired supply block & Doctor-only approval', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const goodReagent = await upsertInventoryItemServer({
      clinicId: 'c-lab',
      name: 'كيت صورة دم',
      category: 'كواشف المعمل',
      unit: 'pack',
      quantity: 10,
      minQuantity: 2,
      lastPurchasePrice: 50,
      expiryDate: '2027-12-31',
    })

    const expiredReagent = await upsertInventoryItemServer({
      clinicId: 'c-lab',
      name: 'كيت منتهي الصلاحية',
      category: 'كواشف المعمل',
      unit: 'pack',
      quantity: 5,
      minQuantity: 1,
      lastPurchasePrice: 20,
      expiryDate: '2020-01-01',
    })

    const testId = await store.createDoc('clinic_lab_tests', {
      clinicId: 'c-lab',
      name: 'CBC',
      code: 'CBC',
      price: 200,
      supplies: [{ itemId: goodReagent.id, itemName: goodReagent.name, quantity: 1 }],
    })

    const order = await createLabOrderServer({
      clinicId: 'c-lab',
      patientId: 'p1',
      patientName: 'كريم عادل',
      patientPhone: '01011223344',
      tests: [{ testId, testName: 'CBC', testCode: 'CBC', price: 200 }],
      orderDate: '2026-12-01',
      assignLabQueue: true,
    })
    assert.equal(order.labQueueNumber, 1)

    // Transition to in_analysis deducts supply once
    const inAnalysis = await transitionLabOrderServer({
      clinicId: 'c-lab',
      orderId: order.id,
      toStatus: 'in_analysis',
      actor: 'فني المعمل',
      actorRole: 'assistant',
    })
    assert.equal(inAnalysis.order.suppliesConsumed, true)
    assert.equal((await store.readDoc(`clinic_inventory_items/${goodReagent.id}`)).quantity, 9)

    // Re-entering in_analysis does NOT double-deduct
    await transitionLabOrderServer({
      clinicId: 'c-lab',
      orderId: order.id,
      toStatus: 'in_analysis',
      actor: 'فني المعمل',
      actorRole: 'assistant',
    })
    assert.equal((await store.readDoc(`clinic_inventory_items/${goodReagent.id}`)).quantity, 9)

    // Assistant cannot approve results
    await assert.rejects(
      () =>
        transitionLabOrderServer({
          clinicId: 'c-lab',
          orderId: order.id,
          toStatus: 'approved',
          actor: 'فني المعمل',
          actorRole: 'assistant',
        }),
      /FORBIDDEN_RESULT_APPROVAL/,
    )

    // Doctor can approve
    const approved = await transitionLabOrderServer({
      clinicId: 'c-lab',
      orderId: order.id,
      toStatus: 'approved',
      actor: 'د. أحمد',
      actorRole: 'doctor',
    })
    assert.equal(approved.order.status, 'approved')

    // Expired reagent blocks analysis
    const expiredTestId = await store.createDoc('clinic_lab_tests', {
      clinicId: 'c-lab',
      name: 'Lipid Profile',
      code: 'LIPID',
      price: 300,
      supplies: [{ itemId: expiredReagent.id, itemName: expiredReagent.name, quantity: 1 }],
    })
    const order2 = await createLabOrderServer({
      clinicId: 'c-lab',
      patientId: 'p2',
      patientName: 'هدى سعيد',
      patientPhone: '01055667788',
      tests: [{ testId: expiredTestId, testName: 'Lipid Profile', testCode: 'LIPID', price: 300 }],
      orderDate: '2026-12-01',
      assignLabQueue: true,
    })
    const blockedRes = await transitionLabOrderServer({
      clinicId: 'c-lab',
      orderId: order2.id,
      toStatus: 'in_analysis',
      actor: 'د. أحمد',
      actorRole: 'doctor',
    })
    assert.ok(blockedRes.blockedReason && blockedRes.blockedReason.includes('منتهي الصلاحية'))
  } finally {
    setErpStoreForTesting(null)
  }
})

test('7. Voice announcement text builder respects customization toggles', () => {
  const txt = buildVoiceAnnouncementText(
    {
      includeTurnNumber: true,
      includePatientName: true,
      includePatientCode: true,
      includeDestination: true,
    },
    {
      turnNumber: 'خمسة',
      patientName: 'أحمد علي',
      patientCode: '10008',
      destination: 'lab',
    },
  )
  assert.ok(txt.includes('الدور رقم خمسة'))
  assert.ok(txt.includes('أحمد علي'))
  assert.ok(txt.includes('10008'))
  assert.ok(txt.includes('المعمل'))
})

test('8. Regression: feature-flags.ts is server-safe (no "use client") and server APIs do not import client featurePermissions', () => {
  const flagsSource = fs.readFileSync(path.resolve('src/lib/feature-flags.ts'), 'utf8')
  assert.equal(/^['"]use client['"]/.test(flagsSource.trimStart()), false)

  const serverRoutes = [
    'src/app/api/clinic/[slug]/expenses/route.ts',
    'src/app/api/clinic/[slug]/inventory/route.ts',
    'src/app/api/clinic/[slug]/lab/route.ts',
    'src/app/api/clinic/[slug]/lab/book/route.ts',
    'src/app/api/clinic/[slug]/queue/route.ts',
  ]
  for (const relPath of serverRoutes) {
    const content = fs.readFileSync(path.resolve(relPath), 'utf8')
    assert.equal(
      content.includes('@/lib/featurePermissions'),
      false,
      `${relPath} must import isClinicFeatureEnabled from @/lib/feature-flags, not client @/lib/featurePermissions`,
    )
  }
})

test('9. Regression BUG-005: All image upload folders enforce unified 2MB (2,097,152 bytes) limit', () => {
  assert.equal(MAX_IMAGE_SIZE_BYTES, 2097152)
  assert.equal(imageLimitMB('doctor_photos'), 2)
  assert.equal(imageLimitMB('hero'), 2)
  assert.equal(imageLimitMB('clinic_logos'), 2)
  assert.equal(imageLimitMB('prescription_templates'), 2)
})

test('10. Regression BUG-001/002/003/004: staff-profile & public settings allowlists expose ERP & Lab feature flags', () => {
  const staffProfileSrc = fs.readFileSync(path.resolve('src/app/api/clinic/[slug]/staff-profile/route.ts'), 'utf8')
  for (const key of ['labEnabled', 'inventoryEnabled', 'expensesEnabled', 'purchasesEnabled', 'labBookingEnabled', 'dualTvEnabled', 'patientPrivacy']) {
    assert.ok(staffProfileSrc.includes(`'${key}'`), `staff-profile allowlist missing ${key}`)
  }

  const publicSettingsSrc = fs.readFileSync(path.resolve('src/app/api/clinic/[slug]/settings/route.ts'), 'utf8')
  for (const key of ['labEnabled', 'labBookingEnabled', 'dualTvEnabled', 'showPatientCodeInBooking']) {
    assert.ok(publicSettingsSrc.includes(`'${key}'`), `public settings allowlist missing ${key}`)
  }
})
