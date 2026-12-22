/**
 * Core ERP domain logic for Yalla Clinic:
 * - Patient permanent numeric codes & Arabic/Phone search normalization
 * - Assistant patient privacy policy & server-side redaction
 * - Unified Expenses & Financial calculations (zero double-counting)
 * - Inventory items, unit conversions, alerts & deterministic autocomplete (no AI)
 * - Laboratory orders, status transitions, results & supply consumption
 * - Dual TV & Voice announcement text builder
 */

export type ExpenseCategory =
  | 'rent'
  | 'electricity'
  | 'salaries'
  | 'purchases'
  | 'maintenance'
  | 'lab_operations'
  | 'other'

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'إيجار',
  electricity: 'كهرباء ومرافق',
  salaries: 'رواتب وأجور',
  purchases: 'مشتريات ومستلزمات',
  maintenance: 'صيانة',
  lab_operations: 'تشغيل المعمل',
  other: 'مصروفات أخرى',
}

export const EXPENSE_CATEGORY_LABELS_EN: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  electricity: 'Electricity & Utilities',
  salaries: 'Salaries & Wages',
  purchases: 'Purchases & Supplies',
  maintenance: 'Maintenance',
  lab_operations: 'Lab Operations',
  other: 'Other Expenses',
}

export type PaymentMethodType = 'cash' | 'instapay' | 'wallet' | 'bank_transfer' | 'card' | 'other'

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodType, string> = {
  cash: 'نقدي (Cash)',
  instapay: 'إنستاباي (InstaPay)',
  wallet: 'محفظة إلكترونية',
  bank_transfer: 'تحويل بنكي',
  card: 'بطاقة بنكية',
  other: 'وسيلة أخرى',
}

export const PAYMENT_METHOD_LABELS_EN: Record<PaymentMethodType, string> = {
  cash: 'Cash',
  instapay: 'InstaPay',
  wallet: 'E-Wallet',
  bank_transfer: 'Bank Transfer',
  card: 'Bank Card',
  other: 'Other',
}

export interface ExpenseEditHistoryEntry {
  editedAt: string
  editedBy: string
  previousAmount: number
  previousDescription: string
  previousCategory: ExpenseCategory
  previousDate: string
  previousPaymentMethod: PaymentMethodType
}

export interface ExpenseRecord {
  id: string
  clinicId: string
  branchId?: string
  branchName?: string
  department: 'clinic' | 'lab' | 'general'
  description: string
  amount: number
  category: ExpenseCategory
  expenseDate: string // YYYY-MM-DD (Cairo) — date expense was incurred
  recordedAt: string // Server ISO timestamp
  recordedTimeCairo: string // HH:mm
  isPaid?: boolean // true = paid cash outflow; false = accrued payable (not yet paid)
  paidAt?: string // Server ISO timestamp of actual cash outflow
  paidDate?: string // YYYY-MM-DD (Cairo) — date cash was actually paid
  paymentMethod: PaymentMethodType
  notes?: string
  receiptUrl?: string
  recordedBy: string
  recordedByRole: string
  sourceType?: 'manual' | 'purchase'
  sourceId?: string
  idempotencyKey?: string
  status: 'active' | 'cancelled'
  cancelledAt?: string
  cancelledBy?: string
  cancelReason?: string
  createdAt?: string
  updatedAt?: string
  editHistory?: ExpenseEditHistoryEntry[]
}

export interface FinancialSummaryInput {
  clinicCollected: number
  clinicTotalBilled: number
  clinicDue: number
  labCollected: number
  labTotalBilled: number
  labDue: number
  expenses: ExpenseRecord[]
  inventoryConsumptionCost?: number
  hasReliableCostRules?: boolean
}

export interface FinancialSummaryOutput {
  totalRevenueCollected: number
  clinicCollected: number
  labCollected: number
  totalBilled: number
  totalDue: number
  totalCashOutflows: number
  manualExpensesTotal: number
  paidPurchasesOutflow: number
  labExpensesOutflow: number
  netCashFlow: number
  inventoryConsumptionCost: number
  accountingProfit: number | null
  accountingProfitNote: string
}

/**
 * Single source of truth for financial summary.
 * Never subtracts both cash purchase payments AND inventory consumption in the same cash-flow metric,
 * and never counts cancelled expenses.
 */
export function calculateFinancialSummary(input: FinancialSummaryInput): FinancialSummaryOutput {
  const activeExpenses = (input.expenses || []).filter((e) => e.status !== 'cancelled')

  let manualExpensesTotal = 0
  let paidOperatingExpensesTotal = 0
  let paidPurchasesOutflow = 0
  let labExpensesOutflow = 0

  for (const exp of activeExpenses) {
    const amt = Math.max(0, Number(exp.amount) || 0)
    const isPaid = exp.isPaid !== false
    if (exp.sourceType === 'purchase') {
      if (isPaid) paidPurchasesOutflow += amt
    } else {
      manualExpensesTotal += amt
      if (isPaid) paidOperatingExpensesTotal += amt
    }
    if (exp.department === 'lab') {
      labExpensesOutflow += amt
    }
  }

  const totalCashOutflows = Number((paidOperatingExpensesTotal + paidPurchasesOutflow).toFixed(2))
  const totalRevenueCollected = Number(((input.clinicCollected || 0) + (input.labCollected || 0)).toFixed(2))
  const netCashFlow = Number((totalRevenueCollected - totalCashOutflows).toFixed(2))
  const consumptionCost = Number((input.inventoryConsumptionCost || 0).toFixed(2))

  // Accounting profit only reported when cost rules are sufficient; separates operating expenses + COGS (consumption)
  // rather than subtracting raw bulk inventory purchases.
  const operatingExpensesExclPurchases = manualExpensesTotal
  const accountingProfit = input.hasReliableCostRules
    ? Number((totalRevenueCollected - operatingExpensesExclPurchases - consumptionCost).toFixed(2))
    : null

  return {
    totalRevenueCollected,
    clinicCollected: Number((input.clinicCollected || 0).toFixed(2)),
    labCollected: Number((input.labCollected || 0).toFixed(2)),
    totalBilled: Number(((input.clinicTotalBilled || 0) + (input.labTotalBilled || 0)).toFixed(2)),
    totalDue: Number(((input.clinicDue || 0) + (input.labDue || 0)).toFixed(2)),
    totalCashOutflows,
    manualExpensesTotal: Number(manualExpensesTotal.toFixed(2)),
    paidPurchasesOutflow: Number(paidPurchasesOutflow.toFixed(2)),
    labExpensesOutflow: Number(labExpensesOutflow.toFixed(2)),
    netCashFlow,
    inventoryConsumptionCost: consumptionCost,
    accountingProfit,
    accountingProfitNote: input.hasReliableCostRules
      ? 'الربح المحاسبي = الإيرادات المحصلة − المصروفات التشغيلية − تكلفة المستلزمات المستهلكة فعليًا (بدون احتساب المشتريات المخزنية مرتين).'
      : 'مؤشر الربح المحاسبي غير مكتمل لعدم توفر تكلفة استهلاك كافة الخدمات.',
  }
}

/* ============================================================================
 * 2. INVENTORY, PURCHASES & DETERMINISTIC AUTOCOMPLETE (NO AI)
 * ============================================================================ */

export type InventoryUnit = 'box' | 'piece' | 'strip' | 'bottle' | 'ml' | 'pack' | 'tube'

export const INVENTORY_UNIT_LABELS: Record<InventoryUnit, string> = {
  box: 'علبة',
  piece: 'قطعة',
  strip: 'شريط',
  bottle: 'زجاجة',
  ml: 'ملليلتر',
  pack: 'عبوة',
  tube: 'أنبوبة',
}

export const INVENTORY_UNIT_LABELS_EN: Record<InventoryUnit, string> = {
  box: 'Box',
  piece: 'Piece',
  strip: 'Strip',
  bottle: 'Bottle',
  ml: 'mL',
  pack: 'Pack',
  tube: 'Tube',
}

export interface InventoryItem {
  id: string
  clinicId: string
  branchId?: string
  name: string
  internalCode: string
  category: string
  unit: InventoryUnit
  quantity: number
  minQuantity: number
  lastPurchasePrice: number
  supplierId?: string
  supplierName?: string
  expiryDate?: string // YYYY-MM-DD
  batchNumber?: string
  status: 'active' | 'inactive'
  notes?: string
  usageCount: number
  unitConversions?: Partial<Record<InventoryUnit, number>>
  /** Which stock this item belongs to. Missing on legacy items: see resolveInventoryItemScope. */
  stockScope?: InventoryStockScope
  createdAt: string
  updatedAt: string
}

/** The clinic and its lab keep separate stock books. */
export type InventoryStockScope = 'clinic' | 'lab'

export function normalizeInventoryScope(value: unknown): InventoryStockScope | null {
  return value === 'lab' || value === 'clinic' ? value : null
}

/**
 * Legacy items have no stockScope. An item that a lab test consumes, or that
 * already has lab consumption movements, is lab stock; everything else is clinic stock.
 */
export function resolveInventoryItemScope(
  item: Pick<InventoryItem, 'id' | 'stockScope'>,
  labItemIds: Set<string>,
): InventoryStockScope {
  const explicit = normalizeInventoryScope(item.stockScope)
  if (explicit) return explicit
  return labItemIds.has(String(item.id)) ? 'lab' : 'clinic'
}

export interface InventoryMovement {
  id: string
  clinicId: string
  branchId?: string
  itemId: string
  itemName: string
  type: 'purchase_in' | 'lab_consume' | 'manual_adjust' | 'purchase_return' | 'expired_writeoff'
  quantityDelta: number
  previousQty: number
  newQty: number
  unitCost: number
  totalCost: number
  referenceType?: 'purchase' | 'lab_order' | 'manual'
  referenceId?: string
  notes?: string
  stockScope?: InventoryStockScope
  createdBy: string
  createdAt: string
}

export interface PurchasePaymentEntry {
  id: string
  amount: number
  paymentMethod: PaymentMethodType
  paidAt: string
  paidDate: string
  expenseId?: string
  recordedBy: string
  notes?: string
  idempotencyKey?: string
}

export interface PurchaseRecord {
  id: string
  clinicId: string
  branchId?: string
  supplierId?: string
  supplierName?: string
  invoiceNumber?: string
  items: Array<{
    itemId: string
    itemName: string
    unit: InventoryUnit
    quantity: number
    unitPrice: number
    totalPrice: number
    expiryDate?: string
    batchNumber?: string
  }>
  totalAmount: number
  paidAmount: number
  dueAmount: number
  paymentStatus: 'paid' | 'partial' | 'on_credit'
  paymentMethod: PaymentMethodType
  received: boolean
  purchaseDate?: string // YYYY-MM-DD (Cairo)
  receivedAt?: string
  paidAt?: string
  expenseId?: string
  paymentHistory?: PurchasePaymentEntry[]
  status: 'completed' | 'returned' | 'cancelled'
  idempotencyKey?: string
  notes?: string
  stockScope?: InventoryStockScope
  createdBy: string
  createdAt: string
  updatedAt?: string
}

export interface SupplierRecord {
  id: string
  clinicId: string
  name: string
  phone?: string
  email?: string
  address?: string
  notes?: string
  createdAt: string
}

export function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F]/g, '') // strip Arabic diacritics
}

/**
 * Deterministic Auto Complete from clinic's own inventory database.
 * Zero AI / external paid APIs.
 * - Matches from first character
 * - Ignores minor spacing & Arabic hamza/yaa differences
 * - Supports Arabic and English
 * - Ranks most frequently used items first, prefix matches before substring matches
 */
export function autocompleteInventoryItems(
  items: InventoryItem[],
  rawQuery: string,
  limit = 10,
): InventoryItem[] {
  const q = normalizeSearchText(rawQuery)
  if (!q) {
    return [...items]
      .filter((i) => i.status !== 'inactive')
      .sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0))
      .slice(0, limit)
  }

  const scored: Array<{ item: InventoryItem; score: number }> = []
  for (const item of items) {
    if (item.status === 'inactive') continue
    const normName = normalizeSearchText(item.name)
    const normCode = normalizeSearchText(item.internalCode)
    const normCat = normalizeSearchText(item.category)

    let score = 0
    if (normName.startsWith(q)) score += 100
    else if (normName.includes(q)) score += 60
    else if (normCode.startsWith(q)) score += 50
    else if (normCat.includes(q)) score += 30
    else continue

    score += Math.min(25, Number(item.usageCount) || 0)
    scored.push({ item, score })
  }

  scored.sort((a, b) => b.score - a.score || (b.item.usageCount || 0) - (a.item.usageCount || 0))
  return scored.slice(0, limit).map((s) => s.item)
}

export interface InventoryAlert {
  itemId: string
  itemName: string
  type: 'out_of_stock' | 'low_stock' | 'near_min' | 'expired' | 'expiring_soon'
  severity: 'critical' | 'warning'
  messageAr: string
}

export function getInventoryAlerts(items: InventoryItem[], todayCairoYmd?: string): InventoryAlert[] {
  const today = todayCairoYmd || new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
  const soonDate = new Date(`${today}T12:00:00Z`)
  soonDate.setUTCDate(soonDate.getUTCDate() + 30)
  const soonYmd = soonDate.toISOString().split('T')[0]

  const alerts: InventoryAlert[] = []
  for (const item of items) {
    if (item.status === 'inactive') continue

    if (item.quantity <= 0) {
      alerts.push({
        itemId: item.id,
        itemName: item.name,
        type: 'out_of_stock',
        severity: 'critical',
        messageAr: `نفد المخزون تمامًا: ${item.name}`,
      })
    } else if (item.quantity <= item.minQuantity) {
      alerts.push({
        itemId: item.id,
        itemName: item.name,
        type: 'low_stock',
        severity: 'warning',
        messageAr: `وصل للحد الأدنى (${item.quantity} / ${item.minQuantity}): ${item.name}`,
      })
    } else if (item.minQuantity > 0 && item.quantity <= Math.ceil(item.minQuantity * 1.25)) {
      alerts.push({
        itemId: item.id,
        itemName: item.name,
        type: 'near_min',
        severity: 'warning',
        messageAr: `اقترب من الحد الأدنى (${item.quantity}): ${item.name}`,
      })
    }

    if (item.expiryDate) {
      if (item.expiryDate < today) {
        alerts.push({
          itemId: item.id,
          itemName: item.name,
          type: 'expired',
          severity: 'critical',
          messageAr: `منتهي الصلاحية (${item.expiryDate}): ${item.name}`,
        })
      } else if (item.expiryDate <= soonYmd) {
        alerts.push({
          itemId: item.id,
          itemName: item.name,
          type: 'expiring_soon',
          severity: 'warning',
          messageAr: `قارب على انتهاء الصلاحية (${item.expiryDate}): ${item.name}`,
        })
      }
    }
  }
  return alerts
}

/* ============================================================================
 * 3. LABORATORY SYSTEM
 * ============================================================================ */

export type LabOrderStatus =
  | 'requested'
  | 'awaiting_sample'
  | 'sample_collected'
  | 'in_analysis'
  | 'ready_for_review'
  | 'approved'
  | 'delivered'
  | 'skipped'
  | 'no_show'
  | 'cancelled'

export const LAB_STATUS_LABELS: Record<LabOrderStatus, string> = {
  requested: 'مطلوب',
  awaiting_sample: 'بانتظار العينة',
  sample_collected: 'داخل المعمل (سحب العينة)',
  in_analysis: 'قيد التحليل بالمعمل',
  ready_for_review: 'النتيجة جاهزة للمراجعة',
  approved: 'تم اعتماد النتيجة',
  delivered: 'تم تسليم النتيجة',
  skipped: 'تم التخطي',
  no_show: 'لم يحضر',
  cancelled: 'ملغى',
}

export const LAB_STATUS_LABELS_EN: Record<LabOrderStatus, string> = {
  requested: 'Requested',
  awaiting_sample: 'Awaiting Sample',
  sample_collected: 'Sample Collected',
  in_analysis: 'In Analysis',
  ready_for_review: 'Ready for Review',
  approved: 'Result Approved',
  delivered: 'Result Delivered',
  skipped: 'Skipped',
  no_show: 'No-show',
  cancelled: 'Cancelled',
}

export interface LabTestSupplyItem {
  itemId: string
  itemName: string
  quantity: number
  unit: InventoryUnit
}

export interface LabTestDefinition {
  id: string
  clinicId: string
  name: string
  code: string
  category?: 'lab' | 'radiology'
  modality?: string
  sampleType: string
  price: number
  expectedDuration: string
  prepInstructions?: string
  requiresFasting?: boolean
  supplies?: LabTestSupplyItem[]
  /** Set on a package: the tests sold together for this item's single price. */
  packageTestIds?: string[]
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface LabOrderTransitionLog {
  fromStatus: LabOrderStatus | null
  toStatus: LabOrderStatus
  at: string
  by: string
  notes?: string
}

export interface LabOrder {
  id: string
  orderNumber: string
  clinicId: string
  branchId?: string
  branchName?: string
  patientId: string
  patientCode?: string
  patientName: string
  patientPhone?: string
  appointmentId?: string
  prescriptionId?: string
  tests: Array<{
    testId: string
    testName: string
    testCode: string
    price: number
    /** Discount on this test only (reception), capped at its price. */
    discountAmount?: number
    sampleType?: string
    prepInstructions?: string
    /** The package this test was booked in. */
    packageId?: string
    packageName?: string
  }>
  /** Net amount due (after all discounts). */
  totalPrice: number
  /** Before discounts; only set when a discount was given. */
  grossPrice?: number
  discountTotal?: number
  invoiceDiscount?: { type: 'fixed' | 'percentage'; value: number; amount: number }
  paidAmount: number
  dueAmount: number
  paymentStatus: 'paid' | 'partial' | 'unpaid' | 'refunded'
  paymentMethod?: PaymentMethodType
  billedWithAppointment?: boolean
  refundedAt?: string
  refundAmount?: number
  paymentHistory?: Array<{
    id: string
    amount: number
    paymentMethod: PaymentMethodType
    paidAt: string
    paidDate: string
    isRefund?: boolean
    recordedBy?: string
  }>
  status: LabOrderStatus
  orderType?: 'lab' | 'radiology' | 'mixed'
  radiologyModality?: string
  clinicalIndication?: string
  requestedBy: string
  requestedAt: string
  orderDate: string // YYYY-MM-DD
  labQueueNumber?: number
  calledAt?: string
  sampleCompletedAt?: string
  skippedAt?: string
  noShowAt?: string
  requeuedAt?: string
  isUrgent?: boolean
  priorityNext?: boolean
  suppliesConsumed?: boolean
  suppliesConsumptionCost?: number
  resultId?: string
  resultPdfUrl?: string
  /** The sample was sent to an outside lab. */
  referral?: {
    partnerId: string
    partnerName: string
    /** Hidden from staff who can't see money. */
    cost?: number
    note?: string
    sentAt: string
    sentBy: string
    receivedAt?: string
    paidAt?: string
    expenseId?: string
  } | null
  /** Tests of the original request, kept when packages were opened into tests. */
  testSignature?: string
  /** A doctor's request from the prescription that the lab has not booked yet. */
  awaitingCheckIn?: boolean
  idempotencyKey?: string
  checkedInAt?: string
  checkedInBy?: string
  transitionHistory: LabOrderTransitionLog[]
  createdAt: string
  updatedAt: string
}

type LabOrderLike = Pick<LabOrder, 'status'> & Partial<Pick<LabOrder, 'labQueueNumber' | 'awaitingCheckIn' | 'prescriptionId'>>

/**
 * A doctor's lab/radiology request is only a request: it stays out of the lab
 * queue, the TV and the samples list until the lab books the patient in.
 * Older doctor requests have no awaitingCheckIn flag, so a prescription-linked
 * order that is still `requested` with no queue number counts too.
 */
export function isLabOrderAwaitingCheckIn(o: LabOrderLike | null | undefined): boolean {
  if (!o || o.status !== 'requested' || o.labQueueNumber) return false
  if (o.awaitingCheckIn === false) return false
  return o.awaitingCheckIn === true || Boolean(o.prescriptionId)
}

/** Booked and waiting to be called into the lab room. */
export function isLabOrderWaitingInQueue(o: LabOrderLike | null | undefined): boolean {
  if (!o) return false
  return (o.status === 'requested' || o.status === 'awaiting_sample') && !isLabOrderAwaitingCheckIn(o)
}

/** The patient has had the sample drawn / the scan done, so a result can be written. */
export const LAB_PERFORMED_STATUSES: LabOrderStatus[] = ['in_analysis', 'ready_for_review', 'approved', 'delivered']

export function isLabOrderPerformed(o: Pick<LabOrder, 'status'> | null | undefined): boolean {
  return Boolean(o && LAB_PERFORMED_STATUSES.includes(o.status))
}

/** Result written but not approved yet. */
export function isLabOrderPendingResult(o: Pick<LabOrder, 'status'> | null | undefined): boolean {
  return Boolean(o && (o.status === 'in_analysis' || o.status === 'ready_for_review'))
}

/** Approved (or already handed over) results that can be printed again. */
export function isLabOrderResultFinal(o: Pick<LabOrder, 'status'> | null | undefined): boolean {
  return Boolean(o && (o.status === 'approved' || o.status === 'delivered'))
}

export interface LabResultRow {
  parameter: string
  value: string
  unit: string
  referenceRange?: string
  flag?: 'normal' | 'high' | 'low' | 'critical'
  critical?: boolean
  notes?: string
}

export interface RadiologyAttachment {
  url: string
  name: string
  type: string
  uploadedAt: string
}

export interface LabResultRecord {
  id: string
  clinicId: string
  orderId: string
  orderNumber: string
  patientId: string
  patientCode?: string
  resultType?: 'lab' | 'radiology'
  testNames: string[]
  sampleCollectedAt?: string
  issuedAt: string
  rows: LabResultRow[]
  radiologyModality?: string
  radiologyFindings?: string
  radiologyImpression?: string
  radiologyRecommendations?: string
  radiologyAttachments?: RadiologyAttachment[]
  notes?: string
  pdfUrl?: string
  approvedBy: string
  approvedAt: string
  /** Kept when an approved result is edited later. */
  firstApprovedAt?: string
  /** Signed code for the report's verification QR; added by the API, never stored. */
  checkToken?: string
}

/* ============================================================================
 * 4. PATIENT PRIVACY & PERMISSIONS
 * ============================================================================ */

export interface PatientPrivacySettings {
  showPatientName: boolean
  showPatientPhone: boolean
  showPatientCode: boolean
  showBookingHistory: boolean
  allowOpenMedicalFile: boolean
  allowViewPrescriptions: boolean
  allowViewLabResults: boolean
  allowEditPatient: boolean
}

export const DEFAULT_PATIENT_PRIVACY_SETTINGS: PatientPrivacySettings = {
  showPatientName: true,
  showPatientPhone: true,
  showPatientCode: true,
  showBookingHistory: true,
  allowOpenMedicalFile: true,
  allowViewPrescriptions: true,
  allowViewLabResults: true,
  allowEditPatient: true,
}

export function normalizePatientPrivacySettings(raw: unknown): PatientPrivacySettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<PatientPrivacySettings>
  return {
    showPatientName: input.showPatientName !== false,
    showPatientPhone: input.showPatientPhone !== false,
    showPatientCode: input.showPatientCode !== false,
    showBookingHistory: input.showBookingHistory !== false,
    allowOpenMedicalFile: input.allowOpenMedicalFile !== false,
    allowViewPrescriptions: input.allowViewPrescriptions !== false,
    allowViewLabResults: input.allowViewLabResults !== false,
    allowEditPatient: input.allowEditPatient !== false,
  }
}

export interface LabPermissionsConfig {
  modules: string[]
  showPatientName: boolean
  showPatientPhone: boolean
  showPatientCode: boolean
  allowApproveResults: boolean
}

export const DEFAULT_LAB_PERMISSIONS: LabPermissionsConfig = {
  modules: ['orders', 'samples', 'tests', 'radiology', 'patients', 'settings', 'inventory', 'accounts', 'finance', 'tv', 'whatsapp'],
  showPatientName: true,
  showPatientPhone: true,
  showPatientCode: true,
  allowApproveResults: true,
}

export function normalizeLabPermissions(raw: unknown): LabPermissionsConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LAB_PERMISSIONS }
  const r = raw as Record<string, any>
  return {
    modules: Array.isArray(r.modules) ? r.modules.map(String) : [...DEFAULT_LAB_PERMISSIONS.modules],
    showPatientName: r.showPatientName !== false,
    showPatientPhone: r.showPatientPhone !== false,
    showPatientCode: r.showPatientCode !== false,
    allowApproveResults: r.allowApproveResults !== false,
  }
}

export function getLabDisplayPatientName(
  record: {
    patientName?: string
    name?: string
    nameHidden?: boolean
    labQueueNumber?: number
    queueNumber?: number
    patientCode?: string
  } | null | undefined,
  labPermissions?: unknown,
): string {
  if (!record) return 'مريض'
  const perms = normalizeLabPermissions(labPermissions)
  if (!perms.showPatientName || record.nameHidden) {
    if (record.patientCode && perms.showPatientCode) return `مريض #${record.patientCode}`
    if (record.labQueueNumber) return `مريض #${record.labQueueNumber}`
    if (record.queueNumber) return `مريض #${record.queueNumber}`
    return 'مريض'
  }
  return String(record.patientName || record.name || 'مريض')
}

export function redactPatientForStaff<T extends Record<string, any>>(
  record: T,
  role: string,
  privacy: PatientPrivacySettings,
  labPrivacy?: Partial<PatientPrivacySettings>,
): T {
  if (role === 'doctor' || role === 'owner') return record
  if (role === 'lab') {
    if (!labPrivacy) return record
    const copy: Record<string, any> = { ...record }
    if (labPrivacy.showPatientName === false) {
      const turnLabel = copy.labQueueNumber ? `مريض #${copy.labQueueNumber}` : copy.queueNumber ? `مريض #${copy.queueNumber}` : 'مريض'
      copy.name = turnLabel
      copy.patientName = turnLabel
      copy.nameHidden = true
    }
    if (labPrivacy.showPatientPhone === false) {
      copy.phone = '••• مخفي •••'
      copy.patientPhone = '••• مخفي •••'
      copy.phoneHidden = true
    }
    if (labPrivacy.showPatientCode === false) {
      copy.patientCode = '••••'
      copy.codeHidden = true
    }
    return copy as T
  }

  const copy: Record<string, any> = { ...record }
  if (!privacy.showPatientName) {
    const turn = copy.queueNumber ?? copy.queue_number
    const turnLabel = turn ? `مريض #${turn}` : 'مريض'
    copy.name = turnLabel
    copy.patientName = turnLabel
    copy.nameHidden = true
  }
  if (!privacy.showPatientPhone) {
    copy.phone = '••• مخفي •••'
    copy.patientPhone = '••• مخفي •••'
    copy.phoneHidden = true
  }
  if (!privacy.showPatientCode) {
    copy.patientCode = '••••'
    copy.codeHidden = true
  }
  return copy as T
}

/* ============================================================================
 * 5. DUAL TV & VOICE ANNOUNCEMENT BUILDER
 * ============================================================================ */

export interface TvAnnouncementContentConfig {
  includePatientName: boolean
  includeTurnNumber: boolean
  includePatientCode: boolean
  includeDestination: boolean
}

export const DEFAULT_TV_ANNOUNCEMENT_CONTENT: TvAnnouncementContentConfig = {
  includePatientName: false,
  includeTurnNumber: true,
  includePatientCode: false,
  includeDestination: true,
}

export function buildVoiceAnnouncementText(
  config: TvAnnouncementContentConfig,
  params: {
    turnNumber?: number | string
    turnPhrase?: string
    patientName?: string
    patientCode?: string
    destination: 'clinic' | 'lab'
  },
): string {
  const parts: string[] = []
  const phrase = params.turnPhrase || 'الدور رقم'
  const destAction = params.destination === 'lab'
    ? 'برجاء التوجه إلى المعمل'
    : 'برجاء التوجه إلى غرفة الكشف'

  if (config.includeTurnNumber && params.turnNumber !== undefined && params.turnNumber !== null) {
    parts.push(`${phrase} ${params.turnNumber}`)
  }
  if (config.includePatientCode && params.patientCode) {
    parts.push(`كود المريض ${params.patientCode}`)
  }
  if (config.includePatientName && params.patientName) {
    parts.push(params.patientName)
  }

  // Fallback to turn number if nothing selected
  if (parts.length === 0 && params.turnNumber !== undefined && params.turnNumber !== null) {
    parts.push(`${phrase} ${params.turnNumber}`)
  }

  if (config.includeDestination) {
    parts.push(destAction)
  }

  return parts.join('، ')
}
