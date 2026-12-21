'use client'

import React, { useState, useRef } from 'react'
import {
  UploadCloud,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Image as ImageIcon,
  Trash2,
  ExternalLink
} from 'lucide-react'
import { validateMediaFile, uploadMediaToStorage, deleteMediaFromStorage } from '@/lib/mediaUpload'
import { imageLimitMB, isProfilePhotoFolder } from '@/lib/profilePhoto'
import { ImageFramingEditor } from './ImageFramingEditor'
import { optimizeImageForUpload, formatBytes, MAX_RAW_IMAGE_BYTES } from '@/lib/imageCompression'
import { useOptionalLanguage } from '@/context/LanguageContext'
import { toast } from 'sonner'
import { confirmDialog } from '@/components/ui/confirm-dialog'

export interface MediaUploaderProps {
  value: string
  onChange: (url: string) => void
  folder?: string
  label?: string
  hint?: string
  maxSizeMB?: number
  aspectRatio?: 'video' | 'square' | 'wide' | 'auto'
  className?: string
}

export function MediaUploader({
  value,
  onChange,
  folder = 'general',
  label,
  hint,
  maxSizeMB = imageLimitMB(folder),
  aspectRatio = 'auto',
  className = ''
}: MediaUploaderProps) {
  const [isUploading, setIsUploading] = useState<boolean>(false)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [source, setSource] = useState<File | string | null>(null)
  const maxBytes = maxSizeMB * 1024 * 1024

  const isRtl = useOptionalLanguage()?.isRtl ?? true
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  // Logos need transparency; everything else can use lossy WebP.
  const isLogo = /logo/i.test(folder)

  const handleProcessFile = async (file: File) => {
    // 1. Validate format/content. Raw size can be large: the image is
    // compressed to WebP before upload, and the final size is checked then.
    let candidate = file
    const validation = await validateMediaFile(file, MAX_RAW_IMAGE_BYTES)
    if (!validation.valid) {
      if (validation.heic) {
        // Safari (and some Android browsers) can decode HEIC: convert it here.
        try {
          candidate = (await optimizeImageForUpload(file, { preserveTransparency: isLogo })).file
        } catch {
          toast.error(L(validation.error || '', validation.errorEn || 'Invalid image file'))
          if (fileInputRef.current) fileInputRef.current.value = ''
          return
        }
      } else {
        toast.error(isRtl ? (validation.error || 'ملف الصورة غير صالح') : (validation.errorEn || 'Invalid image file'))
        if (fileInputRef.current) fileInputRef.current.value = ''
        return
      }
    }

    setSource(candidate)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const upload = async (file: File) => {
    setIsUploading(true)
    try {
      let ready = file
      try {
        ready = (await optimizeImageForUpload(file, { preserveTransparency: isLogo })).file
      } catch {
        // Keep the original if the browser cannot re-encode it.
      }
      if (ready.size > maxBytes) {
        throw new Error(L(
          `حجم الصورة بعد الضغط ${formatBytes(ready.size, true)}، والحد الأقصى ${maxSizeMB} ميجابايت`,
          `The image is ${formatBytes(ready.size, false)} after compression; the limit is ${maxSizeMB} MB`
        ))
      }
      const downloadUrl = await uploadMediaToStorage(ready, folder)
      onChange(downloadUrl)
      setSource(null)
      const saved = file.size - ready.size
      toast.success(saved > 10 * 1024
        ? L(`تم رفع الصورة (${formatBytes(file.size, true)} ← ${formatBytes(ready.size, true)})`,
            `Image uploaded (${formatBytes(file.size, false)} → ${formatBytes(ready.size, false)})`)
        : L('تم رفع الصورة بنجاح', 'Image uploaded'))
    } catch (err: any) {
      console.error('Media upload error:', err)
      const msg = typeof err?.message === 'string' ? err.message : ''
      toast.error((msg && (isRtl || !/[\u0600-\u06FF]/.test(msg))) ? msg : L('تعذر رفع الصورة، يرجى المحاولة ثانيةً', 'Could not upload the image. Please try again.'))
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleProcessFile(file)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleProcessFile(file)
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const handleRemove = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!(await confirmDialog({ title: L('هل أنت متأكد من حذف هذه الصورة؟', 'Remove this image?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    const prev = value
    onChange('')
    if (prev) {
      await deleteMediaFromStorage(prev)
    }
    toast.success(L('تمت إزالة الصورة', 'Image removed'))
  }

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
          {label}
        </label>
      )}

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={handleFileChange}
      />

      {source ? (
        <ImageFramingEditor source={source} portrait={isProfilePhotoFolder(folder)} busy={isUploading}
          maxBytes={maxBytes} onSave={upload} onCancel={() => setSource(null)} />
      ) : value ? (
        /* Image Preview Box */
        <div className="relative rounded-2xl border border-sky-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3 group overflow-hidden">
          <div className="flex items-center gap-3">
            <div className="relative w-24 h-20 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 border border-slate-200 dark:border-slate-700">
              <img
                src={value}
                alt={L('معاينة الصورة', 'Image preview')}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>

            <div className="flex-1 min-w-0 space-y-1 text-start">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block truncate" dir="ltr">
                {value.split('/').pop()?.slice(0, 35) || 'image'}
              </span>
              <span className="text-[0.625rem] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>{L('تم حفظ الصورة على السيرفر', 'Saved to the server')}</span>
              </span>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{L('استبدال من جهازك', 'Replace from device')}</span>
                </button>
                <button type="button" className="text-xs font-bold text-sky-600 hover:underline" onClick={() => setSource(value)}>
                  {L('ضبط المقاس', 'Adjust framing')}
                </button>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <button
                  type="button"
                  onClick={handleRemove}
                  disabled={isUploading}
                  className="text-xs font-bold text-rose-500 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{L('حذف', 'Remove')}</span>
                </button>
              </div>
            </div>
          </div>

          {isUploading && (
            <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center gap-2 text-white text-xs font-bold rounded-2xl">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              <span>{L('جاري ضغط ورفع الصورة...', 'Compressing and uploading...')}</span>
            </div>
          )}
        </div>
      ) : (
        /* Empty Upload Drop-zone */
        <div
          onClick={() => !isUploading && fileInputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition-all select-none ${
            isDragging
              ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 ring-4 ring-sky-400/20'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 hover:bg-sky-50/50 dark:hover:bg-slate-800/50 hover:border-sky-300'
          }`}
        >
          {isUploading ? (
            <div className="flex flex-col items-center gap-2 text-sky-600 dark:text-sky-400">
              <Loader2 className="w-7 h-7 animate-spin" />
              <span className="text-xs font-bold">{L('جاري ضغط ورفع الصورة...', 'Compressing and uploading...')}</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-2xl bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {L('اضغط لاختيار صورة من جهازك، أو اسحب الملف هنا', 'Click to choose an image, or drag it here')}
                </p>
                <p className="text-[0.6875rem] text-slate-400 mt-0.5">
                  {L('JPEG أو PNG أو WebP أو صور iPhone، وبتتحول تلقائيًا لـ WebP أخف', 'JPEG, PNG, WebP or iPhone photos, automatically converted to lighter WebP')}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {hint && (
        <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400 leading-normal">
          {hint}
        </p>
      )}
    </div>
  )
}
