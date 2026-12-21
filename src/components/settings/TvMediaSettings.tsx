'use client'

/** Settings for the media area of the waiting-room screen and its background music. */

import React, { useEffect, useRef, useState } from 'react'
import {
  AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, ClipboardList, Film, ImagePlus, Images,
  Loader2, Music, Pause, Play, Plus, Trash2, Upload, VolumeX,
} from 'lucide-react'
import { toast } from 'sonner'
import { formatBytes, MAX_RAW_IMAGE_BYTES, optimizeImageForUpload } from '@/lib/imageCompression'
import { uploadMediaToStorage, validateMediaFile } from '@/lib/mediaUpload'
import type { TvConfig } from '@/lib/tv-config'
import {
  DEFAULT_TV_INSTRUCTIONS_AR, DEFAULT_TV_INSTRUCTIONS_EN, effectiveTvMediaMode, MAX_TV_IMAGES, MAX_TV_MUSIC_BYTES,
  MAX_TV_VIDEOS, parseTvVideoUrl, TV_MUSIC_TRACKS, type TvMediaConfig, type TvMediaMode,
} from '@/lib/tv-media'
import { TvField, TvGroup, TvSegmented, TvToggle } from './TvSettingsControls'

interface MediaSettingsProps {
  config: TvConfig
  onChange: (patch: Partial<TvConfig>) => void
  isRtl: boolean
  dark?: boolean
}

/** Uploads finish after the user may have changed other fields, so patches always build on the newest media. */
function useMediaPatch(config: TvConfig, onChange: MediaSettingsProps['onChange']) {
  const latest = useRef(config.media)
  useEffect(() => { latest.current = config.media }, [config.media])
  return (patch: Partial<TvMediaConfig> | ((m: TvMediaConfig) => Partial<TvMediaConfig>)) => {
    const next = { ...latest.current, ...(typeof patch === 'function' ? patch(latest.current) : patch) }
    latest.current = next
    onChange({ media: next })
  }
}

const inputClass = (dark: boolean) =>
  dark
    ? 'h-11 w-full min-w-0 rounded-xl border border-white/10 bg-white/5 px-3 text-sm font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#087CF4]'
    : 'h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#087CF4]'
const hintClass = (dark: boolean) => `text-[0.6875rem] font-semibold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`
const iconButton = (dark: boolean) =>
  `grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl border transition-colors disabled:cursor-default disabled:opacity-30 ${
    dark ? 'border-white/10 text-slate-300 hover:bg-white/10' : 'border-border text-muted-foreground hover:bg-secondary hover:text-foreground'
  }`

export function TvSlider({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void
}) {
  return (
    <input
      type="range" aria-label={label} min={min} max={max} step={step} value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-6 w-full cursor-pointer accent-[#087CF4]"
    />
  )
}

export function TvContentSettings({ config, onChange, isRtl, dark = false }: MediaSettingsProps) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const media = config.media
  const setMedia = useMediaPatch(config, onChange)
  const [uploading, setUploading] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const seconds = (n: number) => L(`${n} ثانية`, `${n} sec`)

  const modes: Array<{ value: TvMediaMode; icon: React.ReactNode; label: string; hint: string }> = [
    { value: 'video', icon: <Film />, label: L('فيديو', 'Video'), hint: L('لينكات يوتيوب', 'YouTube links') },
    { value: 'instructions', icon: <ClipboardList />, label: L('تعليمات', 'Instructions'), hint: L('كلام متحرك', 'Animated text') },
    { value: 'images', icon: <Images />, label: L('صور', 'Photos'), hint: L('عرض شرائح', 'Slideshow') },
  ]

  const addImages = async (files: File[]) => {
    const room = MAX_TV_IMAGES - media.images.length
    if (files.length > room) {
      toast.warning(L(`الحد الأقصى ${MAX_TV_IMAGES} صورة`, `The limit is ${MAX_TV_IMAGES} photos`))
    }
    const picked = files.slice(0, Math.max(0, room))
    setUploading(picked.length)
    for (const file of picked) {
      try {
        const check = await validateMediaFile(file, MAX_RAW_IMAGE_BYTES)
        // Safari can decode HEIC, so let the optimiser try before refusing it.
        if (!check.valid && !check.heic) throw new Error(L(check.error || '', check.errorEn || ''))
        const ready = (await optimizeImageForUpload(file, { maxDimension: 1920 })).file
        const url = await uploadMediaToStorage(ready, 'tv_slides')
        setMedia((m) => ({ images: [...m.images, url].slice(0, MAX_TV_IMAGES) }))
      } catch (err) {
        const message = err instanceof Error ? err.message : ''
        const readable = message && (isRtl || !/[\u0600-\u06FF]/.test(message))
        toast.error(`${file.name}: ${readable ? message : L('تعذر رفع الصورة', 'Could not upload the photo')}`)
      } finally {
        setUploading((n) => Math.max(0, n - 1))
      }
    }
  }
  const moveImage = (from: number, to: number) => setMedia((m) => {
    const images = [...m.images]
    images.splice(to, 0, ...images.splice(from, 1))
    return { images }
  })

  const links = media.videoUrls.length ? media.videoUrls : ['']
  const setLink = (index: number, value: string) => setMedia({ videoUrls: links.map((v, i) => (i === index ? value : v)) })

  return (
    <div className="space-y-4">
      <TvGroup dark={dark} icon={<Film />} title={L('يعرض إيه على الشاشة', 'What the screen plays')}>
        <div role="radiogroup" aria-label={L('يعرض إيه على الشاشة', 'What the screen plays')} className="grid grid-cols-3 gap-2">
          {modes.map((m) => {
            const active = media.mode === m.value
            return (
              <button
                key={m.value} type="button" role="radio" aria-checked={active} onClick={() => setMedia({ mode: m.value })}
                className={`motion-press flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 px-2 py-3.5 text-center transition-colors [&_svg]:h-6 [&_svg]:w-6 ${
                  active ? 'border-[#087CF4] bg-[#087CF4]/10 text-[#087CF4]' : dark ? 'border-white/10 text-slate-300 hover:bg-white/5' : 'border-border text-muted-foreground hover:bg-secondary/60'
                }`}
              >
                {m.icon}
                <span className="text-sm font-black">{m.label}</span>
                <span className="text-[0.6875rem] font-semibold">{m.hint}</span>
              </button>
            )
          })}
        </div>
        {media.mode !== 'instructions' && effectiveTvMediaMode(media) === 'instructions' && (
          <p className={hintClass(dark)}>
            {media.mode === 'video'
              ? L('لحد ما تضيف لينك فيديو، الشاشة هتعرض التعليمات.', 'Until you add a video link, the screen shows the instructions.')
              : L('لحد ما تضيف صور، الشاشة هتعرض التعليمات.', 'Until you add photos, the screen shows the instructions.')}
          </p>
        )}
      </TvGroup>

      {media.mode === 'video' && (
        <TvGroup dark={dark} icon={<Play />} title={L('الفيديوهات', 'Videos')}>
          <div className="space-y-2">
            {links.map((link, i) => {
              const ok = parseTvVideoUrl(link) !== null
              const bad = link.trim() !== '' && !ok
              return (
                <div key={i}>
                  <div className="flex items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <input
                        dir="ltr" inputMode="url" value={link} aria-invalid={bad} aria-label={L(`لينك الفيديو ${i + 1}`, `Video link ${i + 1}`)}
                        placeholder="https://youtu.be/..." onChange={(e) => setLink(i, e.target.value)} className={`${inputClass(dark)} pr-10`}
                      />
                      {ok && <CheckCircle2 className="absolute right-3 top-3 h-5 w-5 text-emerald-500" />}
                      {bad && <AlertCircle className="absolute right-3 top-3 h-5 w-5 text-rose-500" />}
                    </div>
                    {(media.videoUrls.length > 1 || link) && (
                      <button type="button" className={iconButton(dark)} title={L('حذف اللينك', 'Remove link')} onClick={() => setMedia({ videoUrls: links.filter((_, n) => n !== i) })}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {bad && (
                    <p className="mt-1 text-[0.6875rem] font-bold text-rose-500">
                      {L('اللينك ده مش مدعوم. استخدم لينك يوتيوب أو لينك مباشر لملف MP4.', 'This link is not supported. Use a YouTube link or a direct MP4 link.')}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
          {links.length < MAX_TV_VIDEOS && links.every((l) => l.trim()) && (
            <button type="button" onClick={() => setMedia({ videoUrls: [...links, ''] })} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-black text-[#087CF4]">
              <Plus className="h-4 w-4" />{L('إضافة فيديو تاني', 'Add another video')}
            </button>
          )}
          <p className={hintClass(dark)}>{L('الفيديوهات بتشتغل ورا بعض وتتكرر. لازم صاحب الفيديو يكون سامح بعرضه خارج يوتيوب.', 'Videos play in order and repeat. The owner must allow playing them outside YouTube.')}</p>
          <TvToggle dark={dark} checked={media.videoSound} onChange={(v) => setMedia({ videoSound: v })} label={L('صوت الفيديو', 'Video sound')} hint={L('لو قفلته تقدر تشغل موسيقى مكانه', 'Turn it off to play music instead')} />
          {media.videoSound && (
            <TvField dark={dark} label={`${L('مستوى صوت الفيديو', 'Video volume')}: ${Math.round(media.videoVolume * 100)}%`}>
              <TvSlider label={L('مستوى صوت الفيديو', 'Video volume')} min={0.05} max={1} step={0.05} value={media.videoVolume} onChange={(v) => setMedia({ videoVolume: v })} />
            </TvField>
          )}
        </TvGroup>
      )}

      {media.mode === 'images' && (
        <TvGroup dark={dark} icon={<Images />} title={L(`الصور (${media.images.length} من ${MAX_TV_IMAGES})`, `Photos (${media.images.length} of ${MAX_TV_IMAGES})`)}>
          <input
            ref={fileRef} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; void addImages(files) }}
          />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {media.images.map((url, i) => (
              <figure key={url} className={`overflow-hidden rounded-xl border ${dark ? 'border-white/10' : 'border-border'}`}>
                <div className="relative aspect-video">
                  <img src={url} alt={L(`صورة ${i + 1}`, `Photo ${i + 1}`)} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                  <span className="absolute start-1.5 top-1.5 grid h-6 min-w-6 place-items-center rounded-lg bg-[#061A38] px-1 text-xs font-black text-white">{i + 1}</span>
                </div>
                <figcaption className="flex justify-between">
                  <button type="button" className={`${iconButton(dark)} !rounded-none !border-0`} disabled={i === 0} title={L('قدّم الصورة', 'Move earlier')} onClick={() => moveImage(i, i - 1)}>
                    <ArrowRight className="h-4 w-4 ltr:rotate-180" />
                  </button>
                  <button type="button" className={`${iconButton(dark)} !rounded-none !border-0 hover:!text-rose-500`} title={L('حذف الصورة', 'Remove photo')} onClick={() => setMedia((m) => ({ images: m.images.filter((u) => u !== url) }))}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button type="button" className={`${iconButton(dark)} !rounded-none !border-0`} disabled={i === media.images.length - 1} title={L('أخّر الصورة', 'Move later')} onClick={() => moveImage(i, i + 1)}>
                    <ArrowLeft className="h-4 w-4 ltr:rotate-180" />
                  </button>
                </figcaption>
              </figure>
            ))}
            {media.images.length < MAX_TV_IMAGES && (
              <button
                type="button" disabled={uploading > 0} onClick={() => fileRef.current?.click()}
                className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#087CF4]/50 text-sm font-black text-[#087CF4] hover:bg-[#087CF4]/5 disabled:cursor-wait"
              >
                {uploading > 0 ? <Loader2 className="h-6 w-6 animate-spin" /> : <ImagePlus className="h-6 w-6" />}
                {uploading > 0 ? L(`باقي ${uploading}`, `${uploading} left`) : L('إضافة صور', 'Add photos')}
              </button>
            )}
          </div>
          <TvField dark={dark} label={`${L('مدة عرض كل صورة', 'Time per photo')}: ${seconds(media.slideSeconds)}`}>
            <TvSlider label={L('مدة عرض كل صورة', 'Time per photo')} min={3} max={60} step={1} value={media.slideSeconds} onChange={(v) => setMedia({ slideSeconds: v })} />
          </TvField>
          <TvField dark={dark} label={L('التنقل بين الصور', 'Change between photos')}>
            <TvSegmented
              dark={dark} name={L('التنقل بين الصور', 'Change between photos')} value={media.slideTransition} onChange={(v) => setMedia({ slideTransition: v })}
              options={[
                { value: 'fade', label: L('ظهور تدريجي', 'Fade') },
                { value: 'slide', label: L('انزلاق', 'Slide') },
                { value: 'zoom', label: L('تقريب بطيء', 'Slow zoom') },
                { value: 'none', label: L('مباشر', 'Instant') },
              ]}
            />
          </TvField>
          <TvField dark={dark} label={L('مقاس الصورة', 'Photo fit')}>
            <TvSegmented
              dark={dark} name={L('مقاس الصورة', 'Photo fit')} value={media.imageFit} onChange={(v) => setMedia({ imageFit: v })}
              options={[
                { value: 'cover', label: L('تملى المساحة', 'Fill the area') },
                { value: 'contain', label: L('الصورة كاملة', 'Show the whole photo') },
              ]}
            />
          </TvField>
        </TvGroup>
      )}

      {/* The instructions are also the fallback, so they stay editable in every mode. */}
      <TvGroup dark={dark} icon={<ClipboardList />} title={L('تعليمات العيادة', 'Clinic instructions')}>
        <textarea
          rows={5} value={config.instructionsText || ''} aria-label={L('تعليمات العيادة', 'Clinic instructions')}
          onChange={(e) => onChange({ instructionsText: e.target.value })}
          placeholder={(isRtl ? DEFAULT_TV_INSTRUCTIONS_AR : DEFAULT_TV_INSTRUCTIONS_EN).join('\n')}
          className={`${inputClass(dark)} !h-auto resize-y py-2.5 leading-relaxed`}
        />
        <p className={hintClass(dark)}>{L('كل تعليمة في سطر، وبتظهر لوحدها على الشاشة. لو سبتها فاضية هتظهر التعليمات الجاهزة.', 'One instruction per line; each appears on its own. Leave empty to use the ready ones.')}</p>
        <TvField dark={dark} label={`${L('مدة كل تعليمة', 'Time per instruction')}: ${seconds(media.instructionSeconds)}`}>
          <TvSlider label={L('مدة كل تعليمة', 'Time per instruction')} min={4} max={60} step={1} value={media.instructionSeconds} onChange={(v) => setMedia({ instructionSeconds: v })} />
        </TvField>
      </TvGroup>
    </div>
  )
}

export function TvMusicSettings({ config, onChange, isRtl, dark = false, slug }: MediaSettingsProps & { slug: string }) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const media = config.media
  const setMedia = useMediaPatch(config, onChange)
  const [playing, setPlaying] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => { audioRef.current?.pause() }, [])
  useEffect(() => { if (audioRef.current) audioRef.current.volume = media.musicVolume }, [media.musicVolume])

  const stop = () => { audioRef.current?.pause(); setPlaying(null) }
  const listen = (url: string) => {
    if (playing === url) return stop()
    audioRef.current?.pause()
    const audio = new Audio(url)
    audio.volume = media.musicVolume
    audio.onended = () => setPlaying(null)
    audioRef.current = audio
    setPlaying(url)
    audio.play().catch(() => {
      if (audioRef.current !== audio) return
      setPlaying(null)
      toast.error(L('تعذر تشغيل الموسيقى', 'Could not play the music'))
    })
  }

  const upload = async (file: File) => {
    if (file.size > MAX_TV_MUSIC_BYTES) {
      toast.error(L(`حجم الملف ${formatBytes(file.size, true)}، والحد الأقصى 12 ميجابايت`, `The file is ${formatBytes(file.size, false)}; the limit is 12 MB`))
      return
    }
    setUploading(true)
    try {
      const body = new FormData()
      body.append('file', file)
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/tv-music`, { method: 'POST', body, credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(isRtl ? data.error : '')
      setMedia({ music: 'custom', musicUrl: data.url, musicName: file.name.replace(/\.[^.]+$/, '').slice(0, 80) })
      toast.success(L('الموسيقى اترفعت. اضغط حفظ عشان توصل للشاشة.', 'Music uploaded. Save to send it to the screen.'))
    } catch (err) {
      toast.error((err instanceof Error && err.message) || L('تعذر رفع الموسيقى. جرّب ملف MP3 تاني.', 'Could not upload the music. Try another MP3 file.'))
    } finally {
      setUploading(false)
    }
  }

  const row = (active: boolean) =>
    `flex items-center gap-2 rounded-2xl border-2 p-1.5 transition-colors ${active ? 'border-[#087CF4] bg-[#087CF4]/10' : dark ? 'border-white/10' : 'border-border'}`
  const listenButton = (url: string, name: string) => (
    <button
      type="button" onClick={() => listen(url)} aria-label={playing === url ? L(`إيقاف ${name}`, `Stop ${name}`) : L(`اسمع ${name}`, `Listen to ${name}`)}
      className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl bg-[#087CF4] text-white hover:bg-[#0769D1]"
    >
      {playing === url ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
    </button>
  )

  return (
    <div className="space-y-4">
      <TvGroup dark={dark} icon={<Music />} title={L('موسيقى الخلفية', 'Background music')}>
        <div role="radiogroup" aria-label={L('موسيقى الخلفية', 'Background music')} className="space-y-2">
          <div className={row(media.music === 'none')}>
            <span className={`grid h-11 w-11 place-items-center rounded-xl ${dark ? 'bg-white/10' : 'bg-secondary'}`}><VolumeX className="h-4 w-4" /></span>
            <button type="button" role="radio" aria-checked={media.music === 'none'} onClick={() => setMedia({ music: 'none' })} className="min-h-11 flex-1 cursor-pointer text-start text-sm font-black">
              {L('من غير موسيقى', 'No music')}
            </button>
          </div>
          {TV_MUSIC_TRACKS.map((track) => {
            const active = media.music === 'preset' && media.musicTrack === track.id
            const name = L(track.ar, track.en)
            return (
              <div key={track.id} className={row(active)}>
                {listenButton(`/audio/tv/${track.id}.mp3`, name)}
                <button type="button" role="radio" aria-checked={active} onClick={() => setMedia({ music: 'preset', musicTrack: track.id })} className="min-h-11 flex-1 cursor-pointer text-start">
                  <span className="block text-sm font-black">{name}</span>
                  <span className={hintClass(dark)}>{L(track.hintAr, track.hintEn)}</span>
                </button>
              </div>
            )
          })}
          {media.musicUrl && (
            <div className={row(media.music === 'custom')}>
              {listenButton(media.musicUrl, media.musicName)}
              <button type="button" role="radio" aria-checked={media.music === 'custom'} onClick={() => setMedia({ music: 'custom' })} className="min-h-11 min-w-0 flex-1 cursor-pointer text-start">
                <span className="block truncate text-sm font-black">{media.musicName || L('موسيقاك', 'Your music')}</span>
                <span className={hintClass(dark)}>{L('ملف رفعته', 'Your upload')}</span>
              </button>
              <button
                type="button" className={iconButton(dark)} title={L('حذف الموسيقى', 'Remove music')}
                onClick={() => { if (playing === media.musicUrl) stop(); setMedia({ musicUrl: '', musicName: '', music: media.music === 'custom' ? 'none' : media.music }) }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        <input
          ref={fileRef} type="file" hidden accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.aac,.ogg,.wav"
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file) }}
        />
        <button
          type="button" disabled={uploading} onClick={() => fileRef.current?.click()}
          className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#087CF4]/50 text-sm font-black text-[#087CF4] hover:bg-[#087CF4]/5 disabled:cursor-wait"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? L('جاري الرفع...', 'Uploading...') : media.musicUrl ? L('استبدل موسيقاك', 'Replace your music') : L('ارفع موسيقى من جهازك', 'Upload your own music')}
        </button>
        <p className={hintClass(dark)}>{L('MP3 أو M4A أو OGG أو WAV لحد 12 ميجابايت.', 'MP3, M4A, OGG or WAV up to 12 MB.')}</p>
      </TvGroup>

      <TvGroup dark={dark} icon={<Music />} title={L('مستوى الصوت', 'Volume')}>
        <TvField dark={dark} label={`${L('صوت الموسيقى', 'Music volume')}: ${Math.round(media.musicVolume * 100)}%`}>
          <TvSlider label={L('صوت الموسيقى', 'Music volume')} min={0.05} max={1} step={0.05} value={media.musicVolume} onChange={(v) => setMedia({ musicVolume: v })} />
        </TvField>
        <TvToggle
          dark={dark} checked={media.duckOnCall} onChange={(v) => setMedia({ duckOnCall: v })}
          label={L('توطية الصوت وقت النداء', 'Lower the sound during a call')}
          hint={L('الفيديو أو الموسيقى يوطى لحد ما النداء يخلص', 'Video or music goes quiet until the call ends')}
        />
        {media.mode === 'video' && media.videoSound && media.music !== 'none' && (
          <p className={`text-[0.6875rem] font-bold ${dark ? 'text-amber-300' : 'text-amber-600'}`}>
            {L('الموسيقى مش هتشتغل مع فيديو بصوت. اقفل «صوت الفيديو» من المحتوى لو عاوز الموسيقى.', 'Music does not play over a video with sound. Turn off “Video sound” in Content to use music.')}
          </p>
        )}
      </TvGroup>
    </div>
  )
}
