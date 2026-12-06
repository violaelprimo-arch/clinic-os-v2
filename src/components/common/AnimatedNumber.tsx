'use client'

import React, { useEffect, useRef, useState } from 'react'
import { containsArabic, translateArabicToEnglish } from '@/lib/arabic-to-english'

const PHONE_LIKE_RE = /^(\+?\d[\d\s()-]{7,}|01\d{8,9})$/
const DATE_OR_TIME_RE = /^\d{4}-\d{2}-\d{2}$|^\d{1,2}[/:]\d{2}([/:]\d{2,4})?$/

export function AnimatedNumber({
  value,
  durationMs = 650,
  className = '',
  prefix = '',
  suffix = '',
}: {
  value: number | string
  durationMs?: number
  className?: string
  prefix?: string
  suffix?: string
}) {
  const numeric = typeof value === 'number' ? value : parseFloat(String(value).replace(/,/g, ''))
  const isValidNum = Number.isFinite(numeric)
  const [display, setDisplay] = useState<number>(isValidNum ? 0 : 0)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    if (!isValidNum) return
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(numeric)
      return
    }
    const start = performance.now()
    const isFloat = !Number.isInteger(numeric)
    const tick = (now: number) => {
      const elapsed = now - start
      const p = Math.min(1, elapsed / durationMs)
      const eased = 1 - Math.pow(1 - p, 3)
      const current = numeric * eased
      setDisplay(isFloat ? Number(current.toFixed(1)) : Math.round(current))
      if (p < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        setDisplay(numeric)
      }
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [numeric, isValidNum, durationMs])

  if (!isValidNum) {
    return <span className={className}>{prefix}{String(value)}{suffix}</span>
  }
  return (
    <span className={className}>
      {prefix}{display.toLocaleString()}{suffix}
    </span>
  )
}

function isPhoneOrDateOrTime(text: string, parent: HTMLElement | null): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  if (PHONE_LIKE_RE.test(trimmed) || DATE_OR_TIME_RE.test(trimmed)) return true
  if (!parent) return false
  if (parent.closest('a[href^="tel:"], [data-no-countup], input, textarea, select, code, pre, script, style, svg')) {
    return true
  }
  const placeholderOrTitle = `${parent.className || ''} ${parent.getAttribute('aria-label') || ''}`.toLowerCase()
  if (placeholderOrTitle.includes('phone') || placeholderOrTitle.includes('tel')) return true
  return false
}

function shouldCountUpElement(el: HTMLElement | null): boolean {
  if (!el) return false
  const cls = String(el.className || '')
  return (
    cls.includes('font-black') ||
    cls.includes('font-bold') ||
    cls.includes('font-mono') ||
    cls.includes('text-xl') ||
    cls.includes('text-2xl') ||
    cls.includes('text-3xl') ||
    cls.includes('text-4xl') ||
    cls.includes('text-5xl') ||
    cls.includes('text-6xl') ||
    cls.includes('text-7xl') ||
    cls.includes('text-8xl')
  )
}

export function GlobalCountUpAndLangBridge({ language }: { language: 'ar' | 'en' }) {
  const originalsMapRef = useRef<WeakMap<Text, string>>(new WeakMap())
  const animatedNodesRef = useRef<WeakSet<Text>>(new WeakSet())
  const activeRafsRef = useRef<Set<number>>(new Set())

  // 1. Automatic English-mode Arabic-to-English Translator (zero Arabic chars in EN mode)
  useEffect(() => {
    if (typeof document === 'undefined') return

    const processTextNode = (node: Text) => {
      const parent = node.parentElement
      if (!parent) return
      if (parent.closest('script, style, textarea, input, select, [contenteditable], [data-no-translate]')) {
        return
      }
      const val = node.nodeValue || ''
      if (language === 'en') {
        if (containsArabic(val)) {
          if (!originalsMapRef.current.has(node)) {
            originalsMapRef.current.set(node, val)
          }
          const translated = translateArabicToEnglish(val)
          if (translated && translated !== val) {
            node.nodeValue = translated
          }
        }
      } else {
        const orig = originalsMapRef.current.get(node)
        if (orig !== undefined && node.nodeValue !== orig) {
          node.nodeValue = orig
          originalsMapRef.current.delete(node)
        }
      }
    }

    const walk = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let current = walker.nextNode()
      while (current) {
        processTextNode(current as Text)
        current = walker.nextNode()
      }
    }

    walk(document.body)

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
          processTextNode(m.target as Text)
        }
        for (const added of m.addedNodes) {
          if (added.nodeType === Node.TEXT_NODE) {
            processTextNode(added as Text)
          } else if (added.nodeType === Node.ELEMENT_NODE) {
            walk(added)
          }
        }
      }
    })

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    })

    return () => observer.disconnect()
  }, [language])

  // 2. Site-wide Number Count-Up from 0 (excluding phone numbers, dates, and times)
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const animateTextNode = (node: Text) => {
      if (animatedNodesRef.current.has(node)) return
      const parent = node.parentElement
      if (!shouldCountUpElement(parent)) return
      const raw = (node.nodeValue || '').trim()
      if (!raw || isPhoneOrDateOrTime(raw, parent)) return

      // Match single standalone numeric counter (e.g., "150", "#12", "1,250", "150 EGP", "150 ج.م", "98%")
      const match = raw.match(/^([#+$]?)(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?(\s*(?:%|EGP|ج\.م|جنيه|min|دقيقة|بالانتظار)?)$/i)
      if (!match) return

      const prefix = match[1] || ''
      const numStr = (match[2] || '').replace(/,/g, '')
      const decStr = match[3] || ''
      const suffix = match[4] || ''
      const target = parseFloat(numStr + decStr)
      if (!Number.isFinite(target) || target <= 0 || target > 1_000_000) return

      // Skip if it looks like a 4-digit year (1990-2099) inside a date string
      if (target >= 1990 && target <= 2099 && !prefix && !suffix) return

      animatedNodesRef.current.add(node)
      const isFloat = Boolean(decStr)
      const hasCommas = (match[2] || '').includes(',')
      const start = performance.now()
      const duration = 550

      const step = (now: number) => {
        if (!node.isConnected) return
        const p = Math.min(1, (now - start) / duration)
        const eased = 1 - Math.pow(1 - p, 3)
        const val = target * eased
        const formattedNum = isFloat
          ? val.toFixed(decStr.length - 1)
          : hasCommas
          ? Math.round(val).toLocaleString('en-US')
          : String(Math.round(val))
        node.nodeValue = `${prefix}${formattedNum}${suffix}`
        if (p < 1) {
          const id = requestAnimationFrame(step)
          activeRafsRef.current.add(id)
        } else {
          node.nodeValue = raw
        }
      }

      const id = requestAnimationFrame(step)
      activeRafsRef.current.add(id)
    }

    const scan = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let current = walker.nextNode()
      while (current) {
        animateTextNode(current as Text)
        current = walker.nextNode()
      }
    }

    scan(document.body)

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const added of m.addedNodes) {
          if (added.nodeType === Node.TEXT_NODE) {
            animateTextNode(added as Text)
          } else if (added.nodeType === Node.ELEMENT_NODE) {
            scan(added)
          }
        }
      }
    })

    observer.observe(document.body, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      for (const id of activeRafsRef.current) cancelAnimationFrame(id)
      activeRafsRef.current.clear()
    }
  }, [])

  return null
}
