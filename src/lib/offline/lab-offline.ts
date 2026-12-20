'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { isQueuedResponse, offlineMutation } from './offline-fetch'
import { listOutbox, OUTBOX_REJECTED_EVENT, OUTBOX_SYNCED_EVENT, type OutboxEntry } from './outbox'

/**
 * Lab / radiology portal offline support.
 *
 * Writes (check-in / call, check-out, sample and status changes, results,
 * payments, new orders) go through `labMutation`, which keeps them on the
 * device when the internet is down. Reads go through `fetchLabSnapshot`,
 * which lays those waiting changes over the last lab data, so every lab
 * screen (and a reload) shows what staff already did, marked `pendingSync`.
 */

type AnyRecord = Record<string, any>

const OFFLINE_ORDER_PREFIX = 'offline_'

function labUrl(slug: string) {
  return `/api/clinic/${encodeURIComponent(slug)}/lab`
}

function actionLabel(body: AnyRecord): { ar: string; en: string } {
  const who = String(body.patientName || '').trim()
  switch (body.action) {
    case 'create_order':
      return body.orderType === 'radiology'
        ? { ar: `طلب أشعة ${who}`, en: `Radiology order for ${who}` }
        : { ar: `طلب تحليل ${who}`, en: `Lab order for ${who}` }
    case 'queue_action': {
      const map: AnyRecord = {
        call: ['دخول مريض للمعمل', 'Patient called in'],
        recall: ['إعادة نداء', 'Recall'],
        skip: ['تخطي دور', 'Skip turn'],
        no_show: ['لم يحضر', 'No-show'],
        requeue: ['رجوع للدور', 'Back to queue'],
        complete_sample: ['خروج المريض (انتهى سحب العينة)', 'Patient out (sample done)'],
      }
      const [ar, en] = map[String(body.queueAction)] || ['تحديث دور المعمل', 'Lab queue update']
      return { ar, en }
    }
    case 'check_in_order':
      return { ar: 'حجز طلب الدكتور في المعمل', en: 'Book doctor request in the lab' }
    case 'transition_order':
      return { ar: `تغيير حالة طلب (${body.toStatus})`, en: `Order status: ${body.toStatus}` }
    case 'save_result':
      return body.resultType === 'radiology'
        ? { ar: body.approve ? 'اعتماد تقرير أشعة' : 'حفظ تقرير أشعة', en: body.approve ? 'Approve radiology report' : 'Save radiology report' }
        : { ar: body.approve ? 'اعتماد نتيجة تحليل' : 'حفظ نتيجة تحليل', en: body.approve ? 'Approve lab result' : 'Save lab result' }
    case 'collect_payment':
      return { ar: body.refund ? 'استرداد مبلغ معمل' : 'تحصيل مبلغ معمل', en: body.refund ? 'Lab refund' : 'Lab payment' }
    default:
      return { ar: 'تعديل في المعمل', en: 'Lab change' }
  }
}

/**
 * Sends a lab action. Offline it is saved on the device (202, queued) and a
 * short notice is shown; the caller should then just reload its data.
 */
export async function labMutation(slug: string, body: AnyRecord): Promise<Response> {
  const isEn = typeof document !== 'undefined' && document.documentElement.lang === 'en'
  if (typeof body.orderId === 'string' && body.orderId.startsWith(OFFLINE_ORDER_PREFIX)) {
    return new Response(JSON.stringify({
      error: isEn
        ? 'This order is still waiting to upload. It can be updated once the internet is back.'
        : 'الطلب ده لسه مستني يترفع. تقدر تكمّل عليه أول ما النت يرجع.',
    }), { status: 409, headers: { 'Content-Type': 'application/json' } })
  }
  const label = actionLabel(body)
  const res = await offlineMutation(labUrl(slug), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  }, { kind: `lab:${String(body.action || 'change')}`, labelAr: label.ar, labelEn: label.en })
  if (isQueuedResponse(res)) {
    toast.success(isEn
      ? 'Offline: saved on this device. It uploads automatically when the internet is back.'
      : 'مفيش إنترنت: اتحفظ على الجهاز وهيترفع تلقائي أول ما النت يرجع', { id: 'yc-lab-offline' })
  }
  return res
}

const QUEUE_STATUS: AnyRecord = {
  call: 'sample_collected',
  skip: 'skipped',
  no_show: 'no_show',
  requeue: 'awaiting_sample',
  complete_sample: 'in_analysis',
}

function parseBody(entry: OutboxEntry): AnyRecord | null {
  try { return entry.body ? JSON.parse(entry.body) : null } catch { return null }
}

/** Applies this clinic's waiting lab changes to a lab snapshot (pure). */
export function overlayLabSnapshot(data: AnyRecord, entries: OutboxEntry[], slug: string): AnyRecord {
  const mine = entries
    .filter((e) => e.slug === slug && e.kind.startsWith('lab:') && e.status !== 'failed')
    .sort((a, b) => a.createdAt - b.createdAt)
  if (!mine.length) return data

  const orders: AnyRecord[] = Array.isArray(data.orders) ? data.orders.map((o: AnyRecord) => ({ ...o })) : []
  const results: AnyRecord[] = Array.isArray(data.results) ? data.results.map((r: AnyRecord) => ({ ...r })) : []
  const byId = new Map(orders.map((o) => [String(o.id), o]))

  for (const entry of mine) {
    const body = parseBody(entry)
    if (!body) continue
    const at = new Date(entry.createdAt).toISOString()

    if (body.action === 'create_order') {
      const tests = Array.isArray(body.tests) ? body.tests : []
      const total = tests.reduce((s: number, t: AnyRecord) => s + (Number(t.price) || 0), 0)
      const paid = Number(body.paidAmount) || 0
      const order: AnyRecord = {
        id: `${OFFLINE_ORDER_PREFIX}${entry.id}`,
        orderNumber: '—',
        patientId: body.patientId || '',
        patientName: body.patientName || '',
        patientPhone: body.patientPhone || '',
        orderType: body.orderType === 'radiology' ? 'radiology' : 'lab',
        radiologyModality: body.radiologyModality || '',
        tests,
        status: body.assignLabQueue ? 'awaiting_sample' : 'requested',
        totalAmount: total,
        totalPrice: total,
        paidAmount: paid,
        dueAmount: Math.max(0, total - paid),
        paymentStatus: body.paymentStatus || (paid >= total ? 'paid' : 'unpaid'),
        appointmentId: body.appointmentId || '',
        prescriptionId: body.prescriptionId || '',
        createdAt: at,
        updatedAt: at,
        orderDate: at.slice(0, 10),
        transitionHistory: [],
        pendingSync: true,
      }
      orders.unshift(order)
      byId.set(order.id, order)
      continue
    }

    const order = byId.get(String(body.orderId || ''))
    if (!order) continue
    order.pendingSync = true
    order.updatedAt = at

    if (body.action === 'check_in_order') {
      const tests = Array.isArray(order.tests) ? order.tests : []
      const keep = Array.isArray(body.testIndexes)
        ? tests.filter((_: AnyRecord, i: number) => body.testIndexes.includes(i))
        : tests
      const total = keep.reduce((s: number, t: AnyRecord) => s + (Number(t.price) || 0), 0)
      order.tests = keep
      order.totalPrice = total
      order.paidAmount = body.paymentStatus === 'paid' ? total : 0
      order.dueAmount = body.paymentStatus === 'paid' ? 0 : total
      order.paymentStatus = body.paymentStatus === 'paid' ? 'paid' : 'unpaid'
      order.status = 'awaiting_sample'
      order.awaitingCheckIn = false
      order.orderDate = at.slice(0, 10)
    } else if (body.action === 'queue_action') {
      const q = String(body.queueAction || '')
      if (q === 'call' && !['requested', 'awaiting_sample', 'skipped', 'no_show'].includes(String(order.status))) {
        order.calledAt = at
      } else if (QUEUE_STATUS[q]) {
        order.status = QUEUE_STATUS[q]
        if (q === 'call') order.calledAt = at
        if (q === 'complete_sample') order.sampleCompletedAt = at
      } else if (q === 'recall') {
        order.calledAt = at
      }
    } else if (body.action === 'transition_order' && body.toStatus) {
      order.status = String(body.toStatus)
    } else if (body.action === 'collect_payment') {
      if (body.refund) {
        order.paymentStatus = 'refunded'
      } else {
        const amount = body.amount !== undefined ? Number(body.amount) : Number(order.dueAmount) || 0
        order.paidAmount = (Number(order.paidAmount) || 0) + amount
        order.dueAmount = Math.max(0, (Number(order.dueAmount) || 0) - amount)
        order.paymentStatus = order.dueAmount <= 0 ? 'paid' : 'partial'
      }
    } else if (body.action === 'save_result') {
      order.status = body.approve ? 'approved' : 'ready_for_review'
      const resultId = String(body.resultId || order.resultId || `${OFFLINE_ORDER_PREFIX}res_${entry.id}`)
      order.resultId = resultId
      const record: AnyRecord = {
        id: resultId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        patientId: order.patientId,
        resultType: body.resultType === 'radiology' ? 'radiology' : 'lab',
        testNames: Array.isArray(body.testNames) && body.testNames.length
          ? body.testNames
          : (order.tests || []).map((t: AnyRecord) => t.testName),
        issuedAt: at,
        rows: Array.isArray(body.rows) ? body.rows : [],
        radiologyModality: body.radiologyModality || order.radiologyModality || '',
        radiologyFindings: body.radiologyFindings || '',
        radiologyImpression: body.radiologyImpression || '',
        radiologyRecommendations: body.radiologyRecommendations || '',
        radiologyAttachments: Array.isArray(body.radiologyAttachments) ? body.radiologyAttachments : [],
        notes: body.notes || '',
        pdfUrl: body.pdfUrl || '',
        approvedBy: body.approve ? 'offline' : '',
        approvedAt: body.approve ? at : '',
        pendingSync: true,
      }
      const index = results.findIndex((r) => String(r.id) === resultId)
      if (index >= 0) results[index] = { ...results[index], ...record }
      else results.unshift(record)
    }
  }

  return { ...data, orders, results }
}

/**
 * GET the lab snapshot (network, or the last stored copy offline) with this
 * device's waiting lab changes laid over it. Same Response shape as fetch.
 */
export async function fetchLabSnapshot(slug: string, url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init)
  if (!res.ok) return res
  const entries = await listOutbox()
  if (!entries.some((e) => e.slug === slug && e.kind.startsWith('lab:'))) return res
  const data = await res.clone().json().catch(() => null)
  if (!data || typeof data !== 'object') return res
  const merged = overlayLabSnapshot(data, entries, slug)
  return new Response(JSON.stringify(merged), {
    status: res.status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Reloads a lab screen when its waiting changes are uploaded or change. */
export function useLabOfflineReload(reload: () => unknown) {
  const ref = useRef(reload)
  useEffect(() => { ref.current = reload })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { void ref.current() }, 400)
    }
    const onSynced = (event: Event) => {
      const kind = (event as CustomEvent<{ entry?: OutboxEntry }>).detail?.entry?.kind || ''
      if (kind.startsWith('lab:')) schedule()
    }
    window.addEventListener(OUTBOX_SYNCED_EVENT, onSynced)
    window.addEventListener(OUTBOX_REJECTED_EVENT, onSynced)
    return () => {
      if (timer) clearTimeout(timer)
      window.removeEventListener(OUTBOX_SYNCED_EVENT, onSynced)
      window.removeEventListener(OUTBOX_REJECTED_EVENT, onSynced)
    }
  }, [])
}
