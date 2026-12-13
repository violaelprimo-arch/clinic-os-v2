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
import { buildUnifiedFinancialReport, getCairoPeriodRange, resolveAppointmentFinancials } from '../src/lib/financial-reporting.ts'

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
  recordPurchasePaymentServer,
  reversePurchaseServer,
  createLabOrderServer,
  collectLabOrderPaymentServer,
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
  const staffRouteSrc = fs.readFileSync(path.resolve('src/app/api/clinic/[slug]/staff-profile/route.ts'), 'utf8')
  assert.ok(staffRouteSrc.includes('clinic: toStaffClinicProfile('), 'staff-profile route must use the whitelisted serializer')
  const staffProfileSrc = fs.readFileSync(path.resolve('src/lib/server/clinic-staff-profile.ts'), 'utf8')
  for (const key of ['labEnabled', 'inventoryEnabled', 'expensesEnabled', 'purchasesEnabled', 'labBookingEnabled', 'dualTvEnabled', 'patientPrivacy']) {
    assert.ok(staffProfileSrc.includes(`'${key}'`), `staff-profile allowlist missing ${key}`)
  }

  const publicSettingsSrc = fs.readFileSync(path.resolve('src/app/api/clinic/[slug]/settings/route.ts'), 'utf8')
  for (const key of ['labEnabled', 'labBookingEnabled', 'dualTvEnabled', 'showPatientCodeInBooking']) {
    assert.ok(publicSettingsSrc.includes(`'${key}'`), `public settings allowlist missing ${key}`)
  }
})

test('11. Mandatory Financial Test: Expense 300 -> Day/Month report -> Edit 400 -> Cancel removes impact', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const appts = [
      { id: 'a1', date: '2026-12-04', servicePrice: 1000, paymentStatus: 'paid', paymentMethod: 'cash', status: 'completed', branch_id: 'main' },
    ]
    const exp = await createExpenseServer({
      clinicId: 'c-mand-1',
      branchId: 'main',
      description: 'مستلزمات تعقيم',
      category: 'supplies',
      amount: 300,
      paymentMethod: 'cash',
      expenseDate: '2026-12-04',
      recordedBy: 'doc1',
      recordedByRole: 'doctor',
    })

    // Day report
    const dayReport = buildUnifiedFinancialReport({
      appointments: appts,
      expenses: await listExpensesServer('c-mand-1'),
      purchases: [],
      fromDate: '2026-12-04',
      toDate: '2026-12-04',
      branchId: 'main',
    })
    assert.equal(dayReport.summary.operatingExpensesTotal, 300)
    assert.equal(dayReport.summary.totalCashOutflows, 300)
    assert.equal(dayReport.summary.netCashFlow, 700)

    // Month report
    const monthReport = buildUnifiedFinancialReport({
      appointments: appts,
      expenses: await listExpensesServer('c-mand-1'),
      purchases: [],
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      branchId: 'all',
    })
    assert.equal(monthReport.summary.operatingExpensesTotal, 300)
    assert.equal(monthReport.summary.netCashFlow, 700)

    // Edit to 400
    await updateExpenseServer({
      clinicId: 'c-mand-1',
      expenseId: exp.id,
      amount: 400,
      editedBy: 'doc1',
    })
    const editedReport = buildUnifiedFinancialReport({
      appointments: appts,
      expenses: await listExpensesServer('c-mand-1'),
      purchases: [],
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      branchId: 'all',
    })
    assert.equal(editedReport.summary.operatingExpensesTotal, 400)
    assert.equal(editedReport.summary.netCashFlow, 600)

    // Cancel removes accounting impact from totals
    await cancelExpenseServer({
      clinicId: 'c-mand-1',
      expenseId: exp.id,
      cancelledBy: 'doc1',
      reason: 'إلغاء اختباري',
    })
    const cancelledReport = buildUnifiedFinancialReport({
      appointments: appts,
      expenses: await listExpensesServer('c-mand-1'),
      purchases: [],
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      branchId: 'all',
    })
    assert.equal(cancelledReport.summary.operatingExpensesTotal, 0)
    assert.equal(cancelledReport.summary.netCashFlow, 1000)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('12. Mandatory Purchase Test: 1000 purchase with 600 paid -> outflow 600, supplier due 400, zero double-counting', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const item = await upsertInventoryItemServer({
      clinicId: 'c-mand-2',
      name: 'سرنجات معقمة',
      category: 'مستلزمات',
      unit: 'box',
      quantity: 0,
      minQuantity: 5,
      lastPurchasePrice: 100,
    })

    const { purchase } = await createPurchaseServer({
      clinicId: 'c-mand-2',
      supplierName: 'مورد الخليج',
      paymentStatus: 'partial',
      paidAmount: 600,
      paymentMethod: 'cash',
      received: true,
      createdBy: 'doc1',
      createdByRole: 'doctor',
      idempotencyKey: 'pur-1000-600',
      items: [
        { itemId: item.id, itemName: item.name, unit: 'box', quantity: 10, unitPrice: 100 },
      ],
    })

    assert.equal(purchase.totalAmount, 1000)
    assert.equal(purchase.paidAmount, 600)
    assert.equal(purchase.dueAmount, 400)

    const updatedItem = await store.readDoc(`clinic_inventory_items/${item.id}`)
    assert.equal(updatedItem.quantity, 10)

    const report = buildUnifiedFinancialReport({
      appointments: [
        { id: 'a1', date: getCairoPeriodRange('today').from, servicePrice: 2000, paymentStatus: 'paid', status: 'completed' },
      ],
      expenses: await listExpensesServer('c-mand-2'),
      purchases: [purchase],
      inventoryItems: [updatedItem],
      fromDate: getCairoPeriodRange('today').from,
      toDate: getCairoPeriodRange('today').to,
    })

    assert.equal(report.summary.totalPurchasesValue, 1000)
    assert.equal(report.summary.paidToSuppliersTotal, 600) // NOT 1000, NOT 1200!
    assert.equal(report.summary.supplierPayablesDue, 400)
    assert.equal(report.summary.totalCashOutflows, 600)
    assert.equal(report.summary.netCashFlow, 1400)
    assert.equal(report.summary.remainingInventoryValue, 1000)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('13. Mandatory Date & Legacy Test: multi-day isolation + legacy expense fallback to Cairo createdAt', () => {
  const expenses = [
    { id: 'e1', clinicId: 'c1', branchId: 'main', description: 'يوم 4', amount: 150, category: 'other', expenseDate: '2026-12-04', paymentMethod: 'cash', recordedBy: 'd', recordedByRole: 'doctor', recordedAt: '2026-12-04T10:00:00Z', status: 'active', editHistory: [] },
    // Legacy expense missing expenseDate, late night Cairo time (22:30 UTC = 00:30 next day Cairo!)
    { id: 'e2', clinicId: 'c1', branchId: 'main', description: 'سجل قديم', amount: 250, category: 'utilities', expenseDate: '', paymentMethod: 'cash', recordedBy: 'd', recordedByRole: 'doctor', recordedAt: '2026-12-04T22:30:00Z', status: 'active', editHistory: [] },
  ]

  const dec4 = buildUnifiedFinancialReport({
    appointments: [],
    expenses: expenses,
    purchases: [],
    fromDate: '2026-12-04',
    toDate: '2026-12-04',
  })
  assert.equal(dec4.summary.operatingExpensesTotal, 150)
  assert.equal(dec4.legacyAudit.missingExpenseDateCount, 1)

  const decMonth = buildUnifiedFinancialReport({
    appointments: [],
    expenses: expenses,
    purchases: [],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  })
  assert.equal(decMonth.summary.operatingExpensesTotal, 400)
})

test('14. Mandatory Lab & Idempotency Test: Lab revenue once, consumption cost, duplicate idempotencyKey ignored', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const expA = await createExpenseServer({
      clinicId: 'c-idem',
      description: 'مصروف متكرر',
      category: 'other',
      amount: 200,
      paymentMethod: 'cash',
      expenseDate: '2026-12-04',
      idempotencyKey: 'dup-exp-key-1',
      recordedBy: 'doc',
      recordedByRole: 'doctor',
    })
    const expB = await createExpenseServer({
      clinicId: 'c-idem',
      description: 'مصروف متكرر',
      category: 'other',
      amount: 200,
      paymentMethod: 'cash',
      expenseDate: '2026-12-04',
      idempotencyKey: 'dup-exp-key-1',
      recordedBy: 'doc',
      recordedByRole: 'doctor',
    })
    assert.equal(expA.id, expB.id)
    assert.equal((await listExpensesServer('c-idem')).length, 1)

    const report = buildUnifiedFinancialReport({
      appointments: [
        { id: 'appt-1', date: '2026-12-04', servicePrice: 500, paymentStatus: 'paid', status: 'completed' },
      ],
      expenses: await listExpensesServer('c-idem'),
      purchases: [],
      labOrders: [
        // Standalone lab order -> counted
        { id: 'lab-1', clinicId: 'c-idem', orderNumber: 'L1', patientId: 'p1', patientName: 'م1', tests: [{ testId: 't1', testName: 'CBC', testCode: 'CBC', price: 300 }], totalPrice: 300, paidAmount: 300, dueAmount: 0, paymentStatus: 'paid', status: 'approved', requestedBy: 'doc', requestedAt: '2026-12-04', orderDate: '2026-12-04', suppliesConsumptionCost: 80, transitionHistory: [], createdAt: '2026-12-04', updatedAt: '2026-12-04' },
        // Linked to appt-1 AND explicitly bundled with appointment fee -> NOT double-counted in revenue
        { id: 'lab-2', clinicId: 'c-idem', appointmentId: 'appt-1', billedWithAppointment: true, orderNumber: 'L2', patientId: 'p1', patientName: 'م1', tests: [{ testId: 't2', testName: 'ESR', testCode: 'ESR', price: 100 }], totalPrice: 100, paidAmount: 100, dueAmount: 0, paymentStatus: 'paid', status: 'approved', requestedBy: 'doc', requestedAt: '2026-12-04', orderDate: '2026-12-04', suppliesConsumptionCost: 20, transitionHistory: [], createdAt: '2026-12-04', updatedAt: '2026-12-04' },
      ],
      fromDate: '2026-12-04',
      toDate: '2026-12-04',
    })

    assert.equal(report.summary.clinicCollected, 500)
    assert.equal(report.summary.labCollected, 300)
    assert.equal(report.summary.totalCollected, 800)
    assert.equal(report.summary.inventoryConsumptionCost, 100)
    assert.equal(report.summary.netCashFlow, 600) // 800 - 200
    assert.equal(report.summary.operatingProfit, 500) // 800 - 200 - 100
  } finally {
    setErpStoreForTesting(null)
  }
})

test('15. Completed unpaid, partial payment, discount, free service & cross-date refund invariants', () => {
  const appts = [
    // Completed medical exam that is still UNPAID -> collected MUST be 0, due 400!
    { id: 'u1', clinicId: 'c1', branchId: 'main', date: '2026-12-01', servicePrice: 400, paymentStatus: 'unpaid', status: 'completed' },
    // Partial payment with discount: 500 original - 100 discount = 400 net, 150 paid -> 250 due
    { id: 'p1', clinicId: 'c1', branchId: 'b2', date: '2026-12-01', servicePrice: 400, originalPrice: 500, discountAmount: 100, paidAmount: 150, paymentStatus: 'partial', status: 'completed', paymentMethod: 'instapay' },
    // Free consultation
    { id: 'f1', clinicId: 'c1', branchId: 'main', date: '2026-12-01', servicePrice: 0, paymentStatus: 'unpaid', status: 'completed' },
    // Paid on Dec 1, refunded on Dec 5
    { id: 'r1', clinicId: 'c1', branchId: 'main', date: '2026-12-01', servicePrice: 300, paidAmount: 300, paymentStatus: 'refunded', refundedAt: '2026-12-05T14:00:00Z', status: 'completed' },
  ]

  assert.equal(resolveAppointmentFinancials(appts[0]).paidAmt, 0)
  assert.equal(resolveAppointmentFinancials(appts[0]).dueAmt, 400)
  assert.equal(resolveAppointmentFinancials(appts[1]).paidAmt, 150)
  assert.equal(resolveAppointmentFinancials(appts[1]).dueAmt, 250)
  assert.equal(resolveAppointmentFinancials(appts[2]).effectivePaymentStatus, 'paid')

  const dec1 = buildUnifiedFinancialReport({
    appointments: appts,
    expenses: [],
    purchases: [],
    branches: [{ id: 'main', name: 'الفرع الرئيسي', isMain: true }, { id: 'b2', name: 'الفرع الثاني' }],
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
  })
  assert.equal(dec1.summary.clinicCollected, 450) // 150 + 300 collected on Dec 1
  assert.equal(dec1.summary.clinicDue, 650) // 400 + 250
  assert.equal(dec1.summary.totalRefunded, 0)
  assert.equal(dec1.summary.netCashFlow, 450)

  const dec5 = buildUnifiedFinancialReport({
    appointments: appts,
    expenses: [],
    purchases: [],
    branches: [{ id: 'main', name: 'الفرع الرئيسي', isMain: true }, { id: 'b2', name: 'الفرع الثاني' }],
    fromDate: '2026-12-05',
    toDate: '2026-12-05',
  })
  assert.equal(dec5.summary.totalRefunded, 300)
  assert.equal(dec5.summary.netCashFlow, -300)

  const dec1To5 = buildUnifiedFinancialReport({
    appointments: appts,
    expenses: [],
    purchases: [],
    branches: [{ id: 'main', name: 'الفرع الرئيسي', isMain: true }, { id: 'b2', name: 'الفرع الثاني' }],
    fromDate: '2026-12-01',
    toDate: '2026-12-05',
  })
  assert.equal(dec1To5.summary.netCashFlow, 150) // 450 collected - 300 refunded
  const branchNetSum = dec1To5.branchComparison.reduce((s, b) => s + b.netCashFlow, 0)
  const timelineNetSum = dec1To5.timeline.reduce((s, t) => s + t.netCashFlow, 0)
  assert.equal(branchNetSum, dec1To5.summary.netCashFlow)
  assert.equal(timelineNetSum, dec1To5.summary.netCashFlow)
})

test('16. Subsequent supplier payment on partial purchase + reversal cancels all linked expenses cleanly', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const item = await upsertInventoryItemServer({
      clinicId: 'c-sup-pay',
      name: 'قفازات جراحية',
      category: 'مستلزمات',
      unit: 'box',
      quantity: 0,
      minQuantity: 5,
      lastPurchasePrice: 100,
    })
    const { purchase } = await createPurchaseServer({
      clinicId: 'c-sup-pay',
      supplierName: 'المورد الطبي',
      purchaseDate: '2026-12-01',
      paidDate: '2026-12-01',
      paymentStatus: 'partial',
      paidAmount: 600,
      paymentMethod: 'cash',
      received: true,
      createdBy: 'doc',
      createdByRole: 'doctor',
      idempotencyKey: 'pur-split-1',
      items: [{ itemId: item.id, itemName: item.name, unit: 'box', quantity: 10, unitPrice: 100 }],
    })

    const { purchase: paidPurchase } = await recordPurchasePaymentServer({
      clinicId: 'c-sup-pay',
      purchaseId: purchase.id,
      amount: 400,
      paymentMethod: 'instapay',
      paidDate: '2026-12-05',
      idempotencyKey: 'pay-split-2',
      recordedBy: 'doc',
      recordedByRole: 'doctor',
    })
    assert.equal(paidPurchase.paidAmount, 1000)
    assert.equal(paidPurchase.dueAmount, 0)
    assert.equal(paidPurchase.paymentStatus, 'paid')

    // Inventory MUST remain 10 (payment does NOT double stock)
    const inv = await store.readDoc(`clinic_inventory_items/${item.id}`)
    assert.equal(inv.quantity, 10)

    const expenses = await listExpensesServer('c-sup-pay')
    assert.equal(expenses.length, 2)

    const repDec1 = buildUnifiedFinancialReport({
      appointments: [],
      expenses,
      purchases: [paidPurchase],
      fromDate: '2026-12-01',
      toDate: '2026-12-01',
    })
    assert.equal(repDec1.summary.paidToSuppliersTotal, 600)

    const repDec5 = buildUnifiedFinancialReport({
      appointments: [],
      expenses,
      purchases: [paidPurchase],
      fromDate: '2026-12-05',
      toDate: '2026-12-05',
    })
    assert.equal(repDec5.summary.paidToSuppliersTotal, 400)

    const reversed = await reversePurchaseServer({
      clinicId: 'c-sup-pay',
      purchaseId: purchase.id,
      cancelledBy: 'doc',
      reason: 'إرجاع كامل',
    })
    assert.equal(reversed.status, 'returned')
    const afterExpenses = await listExpensesServer('c-sup-pay')
    assert.ok(afterExpenses.every((e) => e.status === 'cancelled'))
    const invAfter = await store.readDoc(`clinic_inventory_items/${item.id}`)
    assert.equal(invAfter.quantity, 0)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('17. Concurrent Promise.all idempotency prevents duplicate expenses, purchases & lab consumption', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const [e1, e2, e3] = await Promise.all([
      createExpenseServer({
        clinicId: 'c-race',
        description: 'اشتراك كهرباء',
        amount: 350,
        category: 'electricity',
        expenseDate: '2026-12-04',
        paymentMethod: 'cash',
        idempotencyKey: 'race-exp-1',
        recordedBy: 'doc',
        recordedByRole: 'doctor',
      }),
      createExpenseServer({
        clinicId: 'c-race',
        description: 'اشتراك كهرباء',
        amount: 350,
        category: 'electricity',
        expenseDate: '2026-12-04',
        paymentMethod: 'cash',
        idempotencyKey: 'race-exp-1',
        recordedBy: 'doc',
        recordedByRole: 'doctor',
      }),
      createExpenseServer({
        clinicId: 'c-race',
        description: 'اشتراك كهرباء',
        amount: 350,
        category: 'electricity',
        expenseDate: '2026-12-04',
        paymentMethod: 'cash',
        idempotencyKey: 'race-exp-1',
        recordedBy: 'doc',
        recordedByRole: 'doctor',
      }),
    ])
    assert.equal(e1.id, e2.id)
    assert.equal(e2.id, e3.id)
    assert.equal((await listExpensesServer('c-race')).length, 1)

    const item = await upsertInventoryItemServer({
      clinicId: 'c-race',
      name: 'أنابيب سحب',
      category: 'معمل',
      unit: 'box',
      quantity: 0,
      minQuantity: 2,
      lastPurchasePrice: 50,
    })
    const [p1, p2] = await Promise.all([
      createPurchaseServer({
        clinicId: 'c-race',
        supplierName: 'مورد أ',
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        received: true,
        idempotencyKey: 'race-pur-1',
        createdBy: 'doc',
        createdByRole: 'doctor',
        items: [{ itemId: item.id, itemName: item.name, unit: 'box', quantity: 4, unitPrice: 50 }],
      }),
      createPurchaseServer({
        clinicId: 'c-race',
        supplierName: 'مورد أ',
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        received: true,
        idempotencyKey: 'race-pur-1',
        createdBy: 'doc',
        createdByRole: 'doctor',
        items: [{ itemId: item.id, itemName: item.name, unit: 'box', quantity: 4, unitPrice: 50 }],
      }),
    ])
    assert.equal(p1.purchase.id, p2.purchase.id)
    const finalItem = await store.readDoc(`clinic_inventory_items/${item.id}`)
    assert.equal(finalItem.quantity, 4)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('18. Unpaid accrued expenses & split-date lab collections behave accurately', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const unpaidExp = await createExpenseServer({
      clinicId: 'c-accrual',
      description: 'صيانة جهاز',
      amount: 500,
      category: 'maintenance',
      expenseDate: '2026-12-02',
      isPaid: false,
      paymentMethod: 'cash',
      recordedBy: 'doc',
      recordedByRole: 'doctor',
    })
    const repAccrual = buildUnifiedFinancialReport({
      appointments: [{ id: 'a1', date: '2026-12-02', servicePrice: 1000, paymentStatus: 'paid' }],
      expenses: [unpaidExp],
      purchases: [],
      fromDate: '2026-12-02',
      toDate: '2026-12-02',
    })
    assert.equal(repAccrual.summary.operatingExpensesTotal, 500)
    assert.equal(repAccrual.summary.totalCashOutflows, 0)
    assert.equal(repAccrual.summary.netCashFlow, 1000) // cash not paid out yet

    // Linked lab order billed separately (billedWithAppointment: false)
    const labOrder = await createLabOrderServer({
      clinicId: 'c-accrual',
      patientName: 'مريض معمل',
      patientPhone: '01000000000',
      appointmentId: 'a1',
      billedWithAppointment: false,
      orderDate: '2026-12-02',
      paymentStatus: 'partial',
      paidAmount: 200,
      tests: [{ testId: 't1', testName: 'CBC', testCode: 'CBC', price: 350 }],
      requestedBy: 'doc',
    })
    const completedPay = await collectLabOrderPaymentServer({
      clinicId: 'c-accrual',
      orderId: labOrder.id,
      amount: 150,
      paidDate: '2026-12-04',
      actor: 'doc',
    })
    assert.equal(completedPay.paidAmount, 350)
    assert.equal(completedPay.dueAmount, 0)
    assert.equal(completedPay.paymentStatus, 'paid')

    const repDec2To4 = buildUnifiedFinancialReport({
      appointments: [{ id: 'a1', date: '2026-12-02', servicePrice: 1000, paymentStatus: 'paid' }],
      expenses: [unpaidExp],
      purchases: [],
      labOrders: [completedPay],
      fromDate: '2026-12-02',
      toDate: '2026-12-04',
    })
    assert.equal(repDec2To4.summary.clinicCollected, 1000)
    assert.equal(repDec2To4.summary.labCollected, 350)
    assert.equal(repDec2To4.summary.totalCollected, 1350)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('19. Pagination >550 records + DB read failure propagates loudly without silent empty summary', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    for (let i = 0; i < 560; i++) {
      await store.createDoc('clinic_expenses', {
        clinicId: 'c-many',
        branchId: 'main',
        department: 'clinic',
        description: `مصروف ${i}`,
        amount: 10,
        category: 'other',
        expenseDate: '2026-12-04',
        paymentMethod: 'cash',
        status: 'active',
        recordedAt: '2026-12-04T10:00:00Z',
        editHistory: [],
      })
    }
    const all = await listExpensesServer('c-many')
    assert.equal(all.length, 560)

    store.queryAllByField = async () => {
      throw new Error('SIMULATED_FIRESTORE_FAILURE')
    }
    await assert.rejects(() => listExpensesServer('c-many'), /SIMULATED_FIRESTORE_FAILURE/)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('20. Repo Guardrails: zero UTF-8 mojibake, zero status=completed=paid regressions & canonical TV lab filters', () => {
  const mojibakeRegex = /[ØÙ][\x80-\xBF]|Ã[\x80-\xBF]|â€|ï»¿/
  const scanDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        scanDir(full)
      } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8')
        assert.equal(
          mojibakeRegex.test(content),
          false,
          `Found mojibake in ${full}`,
        )
        if (!full.includes('tests')) {
          const lines = content.split(/\r?\n/)
          for (let idx = 0; idx < lines.length; idx++) {
            const line = lines[idx]
            assert.equal(
              line.includes("paymentStatus === 'paid'") && line.includes("completed"),
              false,
              `Found naive paid=completed check in ${full}:${idx + 1}`,
            )
          }
        }
      }
    }
  }
  scanDir(path.join(process.cwd(), 'src'))

  const queueProjections = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/queue-projections.ts'),
    'utf8',
  )
  assert.ok(queueProjections.includes("'sample_collected'"))
  assert.ok(queueProjections.includes("'awaiting_sample'"))
  assert.ok(queueProjections.includes('hideTvPatientName'))
})
