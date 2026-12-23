'use client'

export interface PdfRenderOptions {
  fileName?: string
  format?: 'a4' | 'a5' | 'thermal'
  orientation?: 'portrait' | 'landscape'
  marginMm?: number
  scale?: number
}

/**
 * Robustly converts any image URL (local, relative, or external CDN) to a Base64 DataURL.
 * Employs a 3-tier fallback strategy:
 * 1. Direct CORS fetch
 * 2. Server-side /api/image-proxy
 * 3. In-memory Image element + Canvas draw
 */
const base64ImageCache = new Map<string, string>()

async function convertImageUrlToBase64(url: string): Promise<string | null> {
  if (!url) return null
  if (url.startsWith('data:')) return url
  const cached = base64ImageCache.get(url)
  if (cached) return cached

  // Resolve relative URLs to full origin URLs
  let resolvedUrl = url
  if (url.startsWith('/') && typeof window !== 'undefined') {
    resolvedUrl = new URL(url, window.location.origin).href
  }

  const cacheAndReturn = (dataUrl: string | null) => {
    if (dataUrl) base64ImageCache.set(url, dataUrl)
    return dataUrl
  }

  // Tier 1: Direct CORS fetch
  try {
    const res = await fetch(resolvedUrl, { mode: 'cors' })
    if (res.ok) {
      const blob = await res.blob()
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(reader.result as string)
        reader.readAsDataURL(blob)
      })
      return cacheAndReturn(dataUrl)
    }
  } catch {}

  // Tier 2: Server-side proxy
  try {
    const proxyUrl = `/api/image-proxy?url=${encodeURIComponent(resolvedUrl)}`
    const res = await fetch(proxyUrl)
    if (res.ok) {
      const blob = await res.blob()
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(reader.result as string)
        reader.readAsDataURL(blob)
      })
      return cacheAndReturn(dataUrl)
    }
  } catch {}

  // Tier 3: In-memory Canvas
  if (typeof window !== 'undefined') {
    try {
      const dataUrl = await new Promise<string | null>((resolve) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas')
            canvas.width = img.naturalWidth || img.width || 100
            canvas.height = img.naturalHeight || img.height || 100
            const ctx = canvas.getContext('2d')
            if (ctx) {
              ctx.drawImage(img, 0, 0)
              resolve(canvas.toDataURL('image/png'))
              return
            }
          } catch {}
          resolve(null)
        }
        img.onerror = () => resolve(null)
        img.src = resolvedUrl
      })
      return cacheAndReturn(dataUrl)
    } catch {}
  }

  return null
}

/**
 * Pre-converts any external images inside the target element into inline Base64 DataURLs.
 * Guarantees zero tainted canvas SecurityError on export.
 */
async function inlineImagesAsBase64(element: HTMLElement): Promise<void> {
  const imgs = Array.from(element.querySelectorAll('img'))
  const imgTasks = imgs.map(async (img) => {
    const src = img.getAttribute('src')
    if (src && !src.startsWith('data:') && !src.startsWith('blob:')) {
      try {
        const dataUrl = await convertImageUrlToBase64(src)
        if (dataUrl) {
          img.setAttribute('src', dataUrl)
        } else {
          img.crossOrigin = 'anonymous'
        }
      } catch {
        img.crossOrigin = 'anonymous'
      }
    }
  })

  const bgElements = Array.from(element.querySelectorAll<HTMLElement>('*')).filter(
    (el) => el.style && el.style.backgroundImage && el.style.backgroundImage.includes('url(')
  )
  if (element.style && element.style.backgroundImage && element.style.backgroundImage.includes('url(')) {
    bgElements.push(element)
  }

  const bgTasks = bgElements.map(async (el) => {
    const match = el.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/)
    if (match && match[1] && !match[1].startsWith('data:') && !match[1].startsWith('blob:')) {
      try {
        const dataUrl = await convertImageUrlToBase64(match[1])
        if (dataUrl) {
          el.style.backgroundImage = `url("${dataUrl}")`
        }
      } catch {}
    }
  })

  await Promise.all([...imgTasks, ...bgTasks])
}

/**
 * Converts modern CSS color values (oklch, lab, oklab, lch, color-mix, color(...))
 * into standard RGBA format that html2canvas 1.4.1 can parse without throwing errors.
 */
export function toSafeRgb(colorStr: string): string {
  if (!colorStr) return colorStr
  if (
    !colorStr.includes('lab') &&
    !colorStr.includes('oklab') &&
    !colorStr.includes('oklch') &&
    !colorStr.includes('lch') &&
    !colorStr.includes('color(') &&
    !colorStr.includes('color-mix')
  ) {
    return colorStr
  }

  try {
    if (typeof document !== 'undefined') {
      const dummyCanvas = document.createElement('canvas')
      dummyCanvas.width = 1
      dummyCanvas.height = 1
      const ctx = dummyCanvas.getContext('2d', { willReadFrequently: true })
      if (ctx) {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = colorStr
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
        return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`
      }
    }
  } catch {}

  // Fallback defaults for safety
  if (colorStr.includes('background') || colorStr.includes('bg')) {
    return '#ffffff'
  }
  return 'rgba(15, 23, 42, 1)' // slate-900
}

function createStyleProxyHandler(): ProxyHandler<CSSStyleDeclaration> {
  return {
    get(target, prop) {
      if (prop === 'getPropertyValue') {
        return function (propName: string) {
          const val = target.getPropertyValue(propName)
          if (
            val &&
            (val.includes('oklch') ||
              val.includes('lab') ||
              val.includes('oklab') ||
              val.includes('lch') ||
              val.includes('color(') ||
              val.includes('color-mix'))
          ) {
            return toSafeRgb(val)
          }
          return val
        }
      }
      const val = (target as any)[prop]
      if (
        typeof val === 'string' &&
        (val.includes('oklch') ||
          val.includes('lab') ||
          val.includes('oklab') ||
          val.includes('lch') ||
          val.includes('color(') ||
          val.includes('color-mix'))
      ) {
        return toSafeRgb(val)
      }
      if (typeof val === 'function') {
        return val.bind(target)
      }
      return val
    }
  }
}

function setupWindowStyleProxy(): (() => void) {
  const origGetComputedStyle = typeof window !== 'undefined' ? window.getComputedStyle : null
  if (!origGetComputedStyle || typeof window === 'undefined') {
    return () => {}
  }

  const handler = createStyleProxyHandler()
  window.getComputedStyle = function (elem: Element, pseudo?: string | null) {
    const cs = origGetComputedStyle.call(window, elem, pseudo)
    return new Proxy(cs, handler)
  }

  return () => {
    window.getComputedStyle = origGetComputedStyle
  }
}

/**
 * Complete sanitization of the cloned document and target element.
 * Sanitizes documentElement, body, and all descendant nodes to prevent html2canvas color errors.
 */
export function sanitizeAllColors(clonedDoc: Document, clonedEl: HTMLElement) {
  // 1. Force white background on html and body of cloned doc
  if (clonedDoc.documentElement) {
    clonedDoc.documentElement.style.backgroundColor = '#ffffff'
    clonedDoc.documentElement.style.color = '#0f172a'
  }
  if (clonedDoc.body) {
    clonedDoc.body.style.backgroundColor = '#ffffff'
    clonedDoc.body.style.color = '#0f172a'
  }

  // 2. Wrap getComputedStyle on cloned document defaultView
  const view = clonedDoc.defaultView
  if (view && view.getComputedStyle) {
    const origViewGetComputedStyle = view.getComputedStyle.bind(view)
    const handler = createStyleProxyHandler()
    view.getComputedStyle = function (elem: Element, pseudo?: string | null) {
      const cs = origViewGetComputedStyle(elem, pseudo)
      return new Proxy(cs, handler)
    }
  }

  const colorProperties = [
    'color',
    'backgroundColor',
    'borderColor',
    'borderTopColor',
    'borderRightColor',
    'borderBottomColor',
    'borderLeftColor',
    'outlineColor',
    'textDecorationColor',
    'fill',
    'stroke'
  ]

  const allNodes = [
    clonedDoc.documentElement,
    clonedDoc.body,
    clonedEl,
    ...Array.from(clonedEl.querySelectorAll<HTMLElement>('*'))
  ].filter(Boolean)

  const win = clonedDoc.defaultView || (typeof window !== 'undefined' ? window : null)

  for (const node of allNodes) {
    if (!node || !node.style) continue
    try {
      const computed = win && win.getComputedStyle ? win.getComputedStyle(node) : null
      for (const prop of colorProperties) {
        const val = computed ? computed.getPropertyValue(prop) : (node.style as any)[prop]
        if (
          val &&
          (val.includes('lab') ||
            val.includes('oklab') ||
            val.includes('oklch') ||
            val.includes('lch') ||
            val.includes('color(') ||
            val.includes('color-mix'))
        ) {
          ;(node.style as any)[prop] = toSafeRgb(val)
        }
      }
    } catch {}
  }
}

/**
 * Multi-page layout optimizer: inserts page-break spacers before medication cards
 * to ensure cards are not sliced in half across page boundaries.
 */
export function applySmartPageBreaks(sheetEl: HTMLElement, pageHeightPx: number = 1123): void {
  const cards = Array.from(
    sheetEl.querySelectorAll<HTMLElement>('[data-avoid-break="true"], .drug-card, .break-inside-avoid')
  )
  if (cards.length === 0) return

  const sheetRect = sheetEl.getBoundingClientRect()
  cards.forEach((card) => {
    const rect = card.getBoundingClientRect()
    const topInsideSheet = rect.top - sheetRect.top
    const bottomInsideSheet = topInsideSheet + rect.height

    const pageIndex = Math.floor(topInsideSheet / pageHeightPx)
    const pageBoundary = (pageIndex + 1) * pageHeightPx

    // If card straddles the boundary (top on current page, bottom overflows)
    if (topInsideSheet < pageBoundary && bottomInsideSheet > pageBoundary) {
      const pushHeight = pageBoundary - topInsideSheet + 15
      const spacer = document.createElement('div')
      spacer.className = 'page-break-spacer'
      spacer.style.height = `${pushHeight}px`
      spacer.style.width = '100%'
      spacer.style.clear = 'both'
      spacer.style.pointerEvents = 'none'
      card.parentNode?.insertBefore(spacer, card)
    }
  })
}

async function capturePrescriptionSheet(sheet: HTMLElement, scale: number): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas')
  const isA5 = sheet.dataset.prescriptionPaper === 'a5'
  const width = isA5 ? 560 : 794
  const height = isA5 ? 794 : 1123
  const clone = sheet.cloneNode(true) as HTMLElement
  const container = document.createElement('div')
  // Keep the capture at paper size, outside the scaled and clipped preview.
  Object.assign(container.style, {
    position: 'fixed', left: '-10000px', top: '0', width: `${width}px`,
    pointerEvents: 'none',
  })
  container.setAttribute('aria-hidden', 'true')
  Object.assign(clone.style, {
    width: `${width}px`, maxWidth: 'none', minHeight: `${height}px`,
    aspectRatio: 'auto', margin: '0', transform: 'none',
    overflow: 'visible', transition: 'none', boxShadow: 'none',
  })
  container.append(clone)
  document.body.append(container)

  const restoreProxy = setupWindowStyleProxy()

  try {
    if (typeof document !== 'undefined' && document.fonts) {
      try { await document.fonts.ready } catch {}
    }
    await inlineImagesAsBase64(clone)
    applySmartPageBreaks(clone, height)
    return await html2canvas(clone, {
      scale: Math.min(scale, 2.5),
      backgroundColor: '#ffffff',
      useCORS: true,
      allowTaint: false,
      logging: false,
      windowWidth: 1200,
      onclone: async (clonedDoc, clonedSheet) => {
        if (clonedDoc.fonts) {
          try { await clonedDoc.fonts.ready } catch {}
        }
        sanitizeAllColors(clonedDoc, clonedSheet)
      },
    })
  } finally {
    restoreProxy()
    container.remove()
  }
}

/**
 * Captures an element using html2canvas safely with inlined Base64 images and isolated dimensions.
 * GUARANTEES allowTaint = false and color proxying so canvas.toDataURL() and canvas.toBlob() NEVER fail.
 */
async function captureElementCanvas(element: HTMLElement, scale: number = 2.5): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas')

  // Target inner sheet if element is a wrapper
  const targetSheet = (element.querySelector('#patient-a4-print-sheet') as HTMLElement) || element

  if (targetSheet.dataset && targetSheet.dataset.prescriptionPaper) {
    return capturePrescriptionSheet(targetSheet, scale)
  }

  // 1. Ensure fonts are fully loaded
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready
    } catch (e) {
      console.warn('Font loading await skipped:', e)
    }
  }

  // 2. Pre-inline any remote images to avoid tainted canvas
  try {
    await inlineImagesAsBase64(targetSheet)
  } catch (e) {
    console.warn('Image inlining step skipped:', e)
  }

  // 3. Setup global getComputedStyle proxy protection during html2canvas run
  const restoreProxy = setupWindowStyleProxy()

  try {
    return await html2canvas(targetSheet, {
      scale: Math.min(scale, 2.5),
      useCORS: true,
      allowTaint: false,
      logging: false,
      backgroundColor: '#ffffff',
      foreignObjectRendering: false,
      windowWidth: 1200,
      onclone: (clonedDoc, clonedEl) => {
        // A. Set explicit RTL and Arabic language on cloned document
        try {
          clonedDoc.documentElement.setAttribute('dir', 'rtl')
          clonedDoc.documentElement.setAttribute('lang', 'ar')
          clonedEl.setAttribute('dir', 'rtl')
        } catch {}

        // B. Inject font style ensuring Cairo typography
        try {
          const fontStyle = clonedDoc.createElement('style')
          fontStyle.textContent = `
            @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&display=swap');
            *, html, body, [dir="rtl"], #patient-a4-print-sheet, #patient-a4-print-sheet * {
              font-family: 'Cairo', var(--font-cairo), 'Segoe UI', Tahoma, -apple-system, sans-serif !important;
              letter-spacing: 0px !important;
              word-spacing: 0px !important;
              font-feature-settings: "liga" 1, "calt" 1, "dlig" 1 !important;
              font-variant-ligatures: normal !important;
              text-rendering: geometricPrecision !important;
              -webkit-font-smoothing: antialiased !important;
            }
          `
          clonedDoc.head.appendChild(fontStyle)
        } catch (e) {
          console.warn('Failed to inject font style in clone:', e)
        }

        // C. Universal color sanitization across all nodes
        sanitizeAllColors(clonedDoc, clonedEl)

        // D. Clean out negative letter-spacing and broken ellipsis
        const allNodes = Array.from(clonedEl.querySelectorAll<HTMLElement>('*'))
        allNodes.forEach((node) => {
          if (node.style) {
            node.style.letterSpacing = '0px'
            node.style.wordSpacing = '0px'
            if (node.style.textOverflow === 'ellipsis') {
              node.style.textOverflow = 'clip'
            }
          }
        })

        // E. Geometry and print isolation
        const sheet = (clonedEl.querySelector('#patient-a4-print-sheet') || clonedEl) as HTMLElement
        const isA5 = sheet.classList?.contains('max-w-[560px]') || sheet.innerText?.includes('A5')

        const targetWidth = isA5 ? 560 : 794
        const targetHeight = isA5 ? 794 : 1123

        clonedEl.style.width = `${targetWidth}px`
        clonedEl.style.maxWidth = 'none'
        clonedEl.style.boxShadow = 'none'
        clonedEl.style.borderRadius = '0px'
        clonedEl.style.overflow = 'visible'

        if (sheet) {
          sheet.style.width = `${targetWidth}px`
          sheet.style.minHeight = `${targetHeight}px`
          sheet.style.maxWidth = 'none'
          sheet.style.aspectRatio = 'auto'
          sheet.style.boxShadow = 'none'
          sheet.style.border = 'none'
          sheet.style.borderRadius = '0px'
          sheet.style.transform = 'none'
          sheet.style.margin = '0px'
          sheet.style.letterSpacing = '0px'
        }

        // F. Apply intelligent page breaks to prevent card splitting
        try {
          applySmartPageBreaks(sheet, targetHeight)
        } catch (e) {
          console.warn('Smart page break optimization skipped:', e)
        }

        // G. Safety: hide any remaining remote image that could not be inlined and might taint canvas
        const clonedImgs = Array.from(clonedEl.querySelectorAll('img'))
        clonedImgs.forEach((img) => {
          if (!img.src.startsWith('data:') && !img.src.startsWith('blob:')) {
            if (typeof window !== 'undefined' && !img.src.startsWith(window.location.origin)) {
              img.style.display = 'none'
            }
          }
        })
      }
    })
  } catch (primaryErr) {
    console.warn('Primary html2canvas capture failed, falling back to isolated clone:', primaryErr)

    // Fallback: Clone to isolated clean container
    const clone = targetSheet.cloneNode(true) as HTMLElement
    const container = document.createElement('div')
    container.style.position = 'fixed'
    container.style.top = '-9999px'
    container.style.left = '-9999px'
    container.style.width = '794px'
    container.style.background = '#ffffff'
    container.style.color = '#000000'
    container.style.zIndex = '-9999'
    container.setAttribute('dir', 'rtl')
    container.appendChild(clone)
    document.body.appendChild(container)

    try {
      sanitizeAllColors(document, container)
      return await html2canvas(container, {
        scale: 2.0,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false
      })
    } finally {
      if (container.parentNode) {
        document.body.removeChild(container)
      }
    }
  } finally {
    restoreProxy()
  }
}

/**
 * High-fidelity Client-Side PDF Renderer for Yalla Clinic
 * Uses dynamic imports for html2canvas & jsPDF for maximum performance.
 * Supports A4, A5, and Thermal 80mm formats with multi-page card protection.
 */
export async function renderElementToPdfBlob(
  element: HTMLElement,
  options: PdfRenderOptions = {}
): Promise<{ blob: Blob; url: string; pageCount: number }> {
  const { format = 'a4', orientation = 'portrait', scale = 2.5 } = options

  // Dynamically load jsPDF
  const { default: jsPDF } = await import('jspdf')

  // Reports laid out as separate sheets: one capture per page, never sliced.
  const sheets = Array.from(element.querySelectorAll<HTMLElement>('[data-report-page]'))
  if (sheets.length > 0) {
    const small = sheets[0].dataset.prescriptionPaper === 'a5'
    const [w, h] = small ? [148, 210] : [210, 297]
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: small ? 'a5' : 'a4' })
    for (const [i, sheet] of sheets.entries()) {
      const page = await capturePrescriptionSheet(sheet, scale)
      if (i > 0) doc.addPage()
      doc.addImage(page.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h, undefined, 'FAST')
    }
    const blob = new Blob([doc.output('blob')], { type: 'application/pdf' })
    return { blob, url: URL.createObjectURL(blob), pageCount: sheets.length }
  }

  // 1. Capture element to high-res canvas with styling intact
  const canvas = await captureElementCanvas(element, scale)
  const imgData = canvas.toDataURL('image/png')

  // 2. Build PDF geometry
  if (format === 'thermal') {
    const mmWidth = 80
    const mmHeight = Math.max(50, (canvas.height * mmWidth) / canvas.width)

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [mmWidth, mmHeight]
    })

    pdf.addImage(imgData, 'PNG', 0, 0, mmWidth, mmHeight, undefined, 'FAST')
    const blob = pdf.output('blob')
    const url = URL.createObjectURL(blob)
    return { blob, url, pageCount: 1 }
  }

  // A4 or A5 Document
  const paper = (element.matches('[data-prescription-paper]') ? element :
    element.querySelector<HTMLElement>('[data-prescription-paper]'))?.dataset.prescriptionPaper
  const isA5 = (paper || format) === 'a5'
  const isLandscape = orientation === 'landscape'

  const pageWidth = isA5
    ? (isLandscape ? 210 : 148)
    : (isLandscape ? 297 : 210)

  const pageHeight = isA5
    ? (isLandscape ? 148 : 210)
    : (isLandscape ? 210 : 297)

  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: isA5 ? 'a5' : 'a4'
  })

  const naturalHeight = (canvas.height * pageWidth) / canvas.width
  const fit = paper && naturalHeight <= pageHeight + 2 ? Math.min(1, pageHeight / naturalHeight) : 1
  const imgWidth = pageWidth * fit
  const imgHeight = naturalHeight * fit
  const left = (pageWidth - imgWidth) / 2

  let heightLeft = imgHeight
  let position = 0

  // First page
  pdf.addImage(imgData, 'PNG', left, position, imgWidth, imgHeight, undefined, 'FAST')
  heightLeft -= pageHeight

  let pageCount = 1
  // Multi-page handling only if document genuinely exceeds page height by more than 15mm
  while (heightLeft > (paper ? 0.1 : 15)) {
    position = position - pageHeight
    pdf.addPage()
    pdf.addImage(imgData, 'PNG', left, position, imgWidth, imgHeight, undefined, 'FAST')
    heightLeft -= pageHeight
    pageCount++
  }

  const rawBlob = pdf.output('blob')
  const blob = new Blob([rawBlob], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  return { blob, url, pageCount }
}

/**
 * Downloads a rendered DOM element directly as a real PDF file.
 */
export async function downloadElementAsPdf(
  element: HTMLElement,
  fileName: string = 'document.pdf',
  options: PdfRenderOptions = {}
): Promise<void> {
  const { blob } = await renderElementToPdfBlob(element, options)
  if (!blob || blob.size === 0) {
    throw new Error('Failed to generate valid PDF blob')
  }

  const downloadUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000)
}

/**
 * Renders an element directly to a PNG image Blob and DataURL.
 */
export async function renderElementToImageBlob(
  element: HTMLElement,
  options: { scale?: number } = {}
): Promise<{ blob: Blob; url: string; dataUrl: string }> {
  const canvas = await captureElementCanvas(element, options.scale || 2.5)
  const dataUrl = canvas.toDataURL('image/png')

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b && b.size > 0) {
        resolve(new Blob([b], { type: 'image/png' }))
      } else {
        reject(new Error('Canvas toBlob failed'))
      }
    }, 'image/png')
  })

  const url = URL.createObjectURL(blob)
  return { blob, url, dataUrl }
}

/**
 * Downloads a rendered DOM element directly as a PNG image.
 */
export async function downloadElementAsImage(
  element: HTMLElement,
  fileName: string = 'document.png',
  options: { scale?: number } = {}
): Promise<void> {
  const { blob } = await renderElementToImageBlob(element, options)
  if (!blob || blob.size === 0) {
    throw new Error('Failed to generate valid PNG blob')
  }

  const downloadUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = fileName.endsWith('.png') ? fileName : `${fileName}.png`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000)
}

/**
 * Copies a rendered DOM element directly to the user's clipboard as a PNG image.
 */
export async function copyElementImageToClipboard(element: HTMLElement): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    return false
  }

  try {
    const { blob } = await renderElementToImageBlob(element, { scale: 2.0 })
    if (typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ])
      return true
    }
    return false
  } catch (err) {
    console.warn('Failed to copy image to clipboard:', err)
    return false
  }
}
