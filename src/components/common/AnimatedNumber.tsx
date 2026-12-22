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

export function GlobalCountUpAndLangBridge({ language, contentVersion = 0 }: { language: 'ar' | 'en'; contentVersion?: number }) {
  const originalsMapRef = useRef<WeakMap<Text, string>>(new WeakMap())
  const animatedNodesRef = useRef<WeakSet<Text>>(new WeakSet())
  const activeRafsRef = useRef<Set<number>>(new Set())

  // Translate only known UI copy, never phonetic transliteration.
  useEffect(() => {
    if (typeof document === 'undefined') return

    const processTextNode = (node: Text) => {
      const parent = node.parentElement
      if (!parent) return
      // An option without a value uses its text as the value, so its text must stay.
      if (parent.closest('select') && !(parent.tagName === 'OPTION' && parent.hasAttribute('value'))) return
      if (parent.closest('script, style, textarea, input, [contenteditable], [data-no-translate], [translate="no"], code, pre')) {
        return
      }
      const val = node.nodeValue || ''
      if (language === 'en') {
        if (containsArabic(val)) {
          const translated = translateArabicToEnglish(val)
          if (translated && translated !== val) {
            originalsMapRef.current.set(node, val)
            node.nodeValue = translated
          }
        }
      } else {
        const orig = originalsMapRef.current.get(node)
        if (orig !== undefined) {
          if (node.nodeValue === translateArabicToEnglish(orig)) node.nodeValue = orig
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
    // contentVersion: new translations arrived, so walk the page again.
  }, [language, contentVersion])

  return null
}
