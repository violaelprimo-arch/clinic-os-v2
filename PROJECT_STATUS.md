# Yalla Clinic (`clinic-os-v2`) — Project Status & Engineering Log

**Last Updated:** 2026-12-04 (Africa/Cairo)  
**Repository:** `violaelprimo-arch/clinic-os-v2`  
**Production Branch:** `master`  
**Previous Verified Baseline:** `5a6686e9da02442c8dc8a0f5d62cf6b523bc9025` (PR #28)  
**Cloudflare Worker:** `clinic-os-v2` (`https://yalla-clinic.com`)  
**Previous Verified Production Worker Version ID:** `13142259-771f-4260-a456-76d4ca839384`  
**Firebase Project:** `clinic-os-d2d1b`  

---

## 0. Doctor Workspace Pro & Premium UI Upgrade (Latest)

### Navigation, Accounts Cards & Login Defaults
- **Sidebar & Routes (`src/app/clinic/[slug]/admin/layout.tsx`, `src/context/LanguageContext.tsx`, `src/app/clinic/[slug]/admin/expenses/page.tsx`)**:
  - Renamed `appointments` (`nav_queue`) from `لوحة اليوم` to **`لوحة الاستقبال`** (`Reception Desk`).
  - Added **`لوحة الدكتور`** (`doctor-workspace`, `/clinic/[slug]/admin/doctor`) directly beneath Reception Desk, gated strictly to `role === 'doctor'`.
  - Removed standalone `expenses` sidebar link while preserving full ERP expenses under `/clinic/[slug]/admin/accounts?tab=expenses` and redirecting legacy `/clinic/[slug]/admin/expenses`.
- **Accounts Sub-Tabs (`src/app/clinic/[slug]/admin/accounts/AccountsClient.tsx`)**:
  - Upgraded plain Revenues / Expenses buttons to interactive Framer Motion cards (with `useReducedMotion`) using Yalla Clinic brand `#086BFA`/`#087CF4` active highlights and live summary counters.
- **Role-Aware Login Defaults (`api/auth/login`, `api/auth/google-clinic-login`, `clinic/[slug]/login`, `login/page.tsx`, `ClinicPublicAccessGuard.tsx`)**:
  - Doctors land on `/clinic/[slug]/admin/doctor` (or read-only `/patients` if suspended); assistants land on `/clinic/[slug]/admin`.

### Shared Prescription Editor, Clinical Extensions, Scoped Drafts & Lab Idempotency
- **`src/components/clinic/PrescriptionEditor.tsx` + `src/app/clinic/[slug]/admin/prescriptions/page.tsx`**:
  - Extracted full 2,580+ line Rx editor cleanly without removing any capability (Protocols, Egyptian Drug Directory + live sync, Favorites, Allergy conflict guardrails, Voice Dictation, Vitals toggle, A4/A5 Standard & Custom Templates, PDF/PNG/Print/WhatsApp).
  - Added backward-compatible **`chiefComplaint`** (`الشكوى الرئيسية`), **`medicalHistory`** (`التاريخ المرضي`), **`followUpDate`** (`موعد المتابعة القادم`), and **`radiologyOrders`** (`الأشعة المطلوبة`) across `A4Prescription.tsx`, `printService.ts`, `prescriptions/route.ts`, `prescription/[appointmentId]`, `PatientProfileClient.tsx`, and `VisitDetailsModal.tsx`.
  - Replaced legacy `yalla_rx_draft_${slug}` browser draft key with composite **`buildPrescriptionDraftScope`** (`clinic + branch + doctor + patient + appointment`) backed by authenticated `/api/clinic/[slug]/prescriptions/drafts` (`GET`/`PUT`/`DELETE`, doctor-only) with live sync states (`جاري الحفظ` / `تم الحفظ` / `توجد تعديلات غير محفوظة` / `تعذر الحفظ` / `غير متصل بالإنترنت`).
  - Added deterministic **`buildLabOrderIdempotencyKey`** & server deduplication in `erp-store.ts` (`createLabOrderServer`) to prevent duplicate lab orders on repeated Rx saves.

### Doctor Workspace Pro (`/clinic/[slug]/admin/doctor`) & Queue Timer
- **`src/lib/server/queue-transition.ts` & `src/lib/examTimer.ts`**:
  - Added **`pause`** and **`resume`** queue actions, `allowOverrideActive` overlap guardrail (`409 ANOTHER_EXAM_IN_PROGRESS`), and accurate pause-excluding server-timestamp consultation duration across browser reloads.
- **Modular Workspace (`src/components/clinic/doctor/*` + `DoctorWorkspaceClient.tsx`)**:
  - Compact medical Hero Banner with 3D-style SVG ECG/Rx illustrations respecting `prefers-reduced-motion` + Focus Mode + animation toggle.
  - Real-time Stats Grid, Current Patient Deck (strictly real fields + allergy/chronic alerts + server timer + full queue transitions), Collapsible Live Queue Sidebar (WebSocket room + HTTP fallback), and 7 stateful tabs kept mounted across switches + safe opt-in keyboard shortcuts (`Alt+1..7`, `Alt+F`, `Alt+N`).

---

## 1. Summary of Completed Work (Audit & Recovery Release)

### Backend Storage, Atomicity & Financial Reporting
- **`src/lib/server/firebase-rest.ts`**
  - Added retry-with-exponential-backoff (`requestWithRetry`, up to 3 attempts on `429/500/502/503/504`/network errors) for Firestore REST reads and queries.
  - Increased `queryDocumentsByField` cap from `100` to `1000` and added cursor-paginated `queryAllDocumentsByField(collection, field, value, pageSize = 500)` (`__name__` ascending cursor up to 25,000 docs).
  - Implemented `runFirestoreTransaction<T>(work)` using `:beginTransaction` / `:commit` / `:rollback` with retries on `409/412/429`.
- **`src/lib/clinic-erp.ts`**
  - Extended `ExpenseRecord` with `isPaid`, `paidAt`, `paidDate`, `idempotencyKey`, `createdAt`, `updatedAt`.
  - Extended `PurchaseRecord` with `purchaseDate`, `receivedAt`, `paidAt`, `paymentHistory` (`PurchasePaymentEntry[]`), `updatedAt`.
  - Extended `LabOrder` with `billedWithAppointment`, `refundedAt`, `refundAmount`, and split-date `paymentHistory`.
  - Updated `calculateFinancialSummary` to distinguish accrued vs cash-paid expenses (`exp.isPaid !== false`).
- **`src/lib/financial-reporting.ts`**
  - Exported shared `resolveAppointmentFinancials(item)` so completed-but-unpaid visits are **never** treated as paid; handles partial payments, discounts, free visits, pending bank verification, and refunds uniformly.
  - Updated `buildUnifiedFinancialReport` to track refunds on their actual Cairo refund date (`refundedAt`), split operating expense accrual (`expenseDate`) from actual cash payment (`paidDate`), include separately billed lab orders linked to appointments (`billedWithAppointment !== true`), handle split-date supplier/lab installment payments without double-counting, and set `hasReliableCostRules` conservatively when consumption rules or unit costs are incomplete.
- **`src/lib/server/erp-store.ts`**
  - Switched `listExpensesServer`, `listPurchasesServer`, `listInventoryItemsServer`, and `listLabOrdersServer` to paginated `queryAllErpByField` and removed silent `.catch(() => [])` error swallowing so Firestore read errors fail closed.
  - Wrapped `createExpenseServer` (with deterministic idempotency), `createPurchaseServer`, `recordPurchasePaymentServer`, `reversePurchaseServer` (cancelling all linked installment expenses), `consumeLabSuppliesForOrderServer`, and `collectLabOrderPaymentServer` inside `runInErpTransaction` (real transactional rollback in both Firestore REST and the serialized `createInMemoryErpStore`).

### API Routes & RBAC / Privacy Hardening
- **`src/app/api/clinic/[slug]/finance/route.ts`**: Removed silent `.catch(() => [])` fallbacks and `slice(0, 200)` truncation; loads full paginated data, fails closed (`503`/`500`), returns redacted period appointments enriched with `financials`, and enforces assistant `branchId` & `assistantPermissions`.
- **`src/app/api/clinic/[slug]/expenses/route.ts`**: Added error handling on `GET`, enforced assistant `branchId` scoping on `GET`/`POST`, and forwarded `isPaid`/`paidDate` on create & update.
- **`src/app/api/clinic/[slug]/inventory/route.ts`**: Switched to `queryAllDocumentsByField` without silent `.catch(() => [])`, enforced assistant `branchId` isolation, verified clinic ownership on `upsert_supplier`, added `record_payment` action calling `recordPurchasePaymentServer`, and made `adjust_stock` transactional.
- **`src/app/api/clinic/[slug]/lab/route.ts`**: Switched to `queryAllDocumentsByField`, enforced assistant `branchId` isolation, verified test clinic ownership on `upsert_test`, wired `collect_payment` to atomic `collectLabOrderPaymentServer`, and redacted lab results for assistants per `patientPrivacy`.
- **`src/app/api/clinic/[slug]/queue/route.ts`**: Switched Dual TV lab query to `queryAllDocumentsByField`, fixed canonical lab status matching (`sample_collected`/`in_analysis` vs `requested`/`awaiting_sample`), and enforced `hideTvPatientName` (`tvSettings.showPatientName === false || patientPrivacy.showPatientName === false`) across both `tvQueue` and `labQueue`.
- **`src/app/api/clinic/[slug]/patients/search/route.ts`**: Replaced client-SDK `getDocs` calls with authenticated `getCurrentClinicStaff` + server-side `queryAllDocumentsByField`, enforcing assistant `branchId` and `patientPrivacy.showPatientPhone`/`showPatientName` during search.
- **`src/app/api/clinic/[slug]/staff-profile/route.ts`**: Included `staffRole` & `staffBranchId` on authenticated staff profile responses.

### UI UTF-8 Encoding, Live Sync & Exports
- **`src/app/clinic/[slug]/admin/finance/page.tsx`**: Restored clean UTF-8 Arabic across the entire page (0 mojibake), added `AbortController` + request sequence guard, subscribed to `clinic_payment_confirmed` + `clinic_erp_updated` + `subscribeClinicQueueSignal`, passed accurate `isDoctor` & `labEnabled` to `<ExpensesTab />`, used `unifiedReport.branchComparison`, and wired complete ERP totals/details into Print & Excel.
- **`src/app/clinic/[slug]/admin/analytics/AnalyticsClient.tsx`**: Added `AbortController`, request sequence guard, live ERP/payment signal refresh, visible `financeError` retry banner, and replaced client-side `status === 'completed'` fallbacks with `resolveAppointmentFinancials`.
- **`src/app/clinic/[slug]/admin/accounts/AccountsClient.tsx`**: Removed Firestore `limit(300)` cap in favor of `/api/clinic/[slug]/finance` (with clean un-capped fallback when finance module is disabled), dynamic `isDoctor`, `resolveAppointmentFinancials` across KPIs/filters/badges/invoices, and full unified Print & Excel exports.
- **`src/components/clinic/ExpensesTab.tsx`**, **`src/app/clinic/[slug]/admin/inventory/page.tsx`**, **`src/app/clinic/[slug]/admin/lab/page.tsx`**: Added live cross-tab signals (`clinic_erp_updated` + `publishClinicQueueSignal`), `isPaid`/`paidDate` expense controls, `purchaseDate` + subsequent **"سداد دفعة للمورد"** modal for partial/credit purchases, and partial payment + refund controls in Lab.
- **`src/lib/excelExport.ts`**, **`src/lib/printService.ts`**, **`src/components/clinic/ShiftClosingModal.tsx`**, **`src/app/clinic/[slug]/admin/patients/[patientId]/PatientProfileClient.tsx`**, **`src/app/clinic/[slug]/patient/page.tsx`**, **`src/lib/whatsappShare.ts`**: Replaced all remaining `status === 'completed' -> paid` bugs with `resolveAppointmentFinancials`, added Purchase & Lab worksheets and Cash Outflow/Net Cash Flow print blocks, and removed the mojibake JSDoc example.

---

## 2. Verification & Test Results (Executed Locally on Windows 11, Node v22.23.5)

- `npx tsc --noEmit`: **PASS (Exit 0, 0 errors)**
- `npx eslint --quiet` on all 21 modified/created source files: **PASS (Exit 0, 0 errors)**
- Broad Unit & ERP Test Run (`node --import ./scripts/register-test-loader.mjs --test ...` across **20 test files**, including all **20 tests** in `tests/clinic-erp-system.test.mjs`, plus WhatsApp, Finance/Analytics, Queue, RBAC, and Capacity suites): **PASS (153 / 153 passed, 0 failed, 0 skipped)**
- `npm run build` (Next.js 16.3.8 production build): **PASS (Exit 0)**
- `npm run build:cloudflare` on local Windows: Next.js production compile succeeded cleanly; OpenNext packaging hit Windows unprivileged symlink limitation (`EPERM: operation not permitted, symlink` inside `@opennextjs/aws`). Full Linux OpenNext bundle & `wrangler deploy --dry-run` validation executes via GitHub Actions `Verify clinic owner builder & access policy` (`ubuntu-latest`) and Cloudflare **`Workers Builds: clinic-os-v2`**.
- Note on unedited pre-existing suites without CI secrets: `tests/landing-api.test.mjs` (#9 owner Firebase login mock -> `403` without local owner claim config) and `tests/security-access.test.mjs` require local/CI env secrets; neither file was altered in this release.

---

## 3. Setup & Continuation Guide on Any PC

```bash
git clone https://github.com/violaelprimo-arch/clinic-os-v2.git
cd clinic-os-v2
git checkout master && git pull --rebase origin master
# Requires Node.js >= 22 (verified on v22.23.5)
npm ci
npx tsc --noEmit
npm test
npm run build
```

- Pushing / merging to `master` automatically triggers **`Workers Builds: clinic-os-v2`** in Cloudflare Workers to build on Linux and deploy live to `https://yalla-clinic.com` while preserving existing `wrangler.toml` Smart Placement, Worker Secrets, `QUEUE_ROOM` Durable Objects, and Cron triggers.
