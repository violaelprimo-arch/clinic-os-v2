'use client'

/**
 * Data-free staff chrome shown while the server validates the clinic session.
 *
 * It must match the real shell pixel-for-pixel (dark navy sidebar with the
 * same width and compact preference, 72px top bar, light content area), or
 * the first paint shows a different, older-looking layout that then jumps.
 * No confidential data is cached or shown.
 */
export function ClinicAdminBootShell({ dir }: { dir?: 'rtl' | 'ltr' | string }) {
  // Without an explicit dir the shell inherits <html dir>, which the head
  // script sets from the saved language before first paint.
  const en = dir === 'ltr'
  return (
    <div
      dir={dir}
      aria-busy="true"
      className="flex h-screen w-full overflow-hidden bg-background text-foreground"
    >
      <aside className="yc-sidebar dark hidden shrink-0 flex-col border-e border-white/5 bg-gradient-to-b from-[#0B1E45] to-[#06132E] shadow-xl lg:flex" aria-hidden="true">
        <div className="flex h-[72px] shrink-0 items-center px-3.5">
          <img src="/brand/yalla-clinic/app-icon.webp" alt="" className="ms-1 h-9 w-9 rounded-2xl object-contain" />
          <span className="yc-sb-label ms-3 text-sm font-black tracking-tight text-white/90">Yalla Clinic</span>
        </div>
        <div className="px-3 pb-2">
          <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-2.5">
            <div className="h-10 w-10 shrink-0 rounded-2xl bg-white/10" />
            <div className="yc-sb-label flex flex-1 flex-col gap-2">
              <div className="h-2.5 w-24 rounded-full bg-white/15" />
              <div className="h-2 w-16 rounded-full bg-white/10" />
            </div>
          </div>
        </div>
        <div className="space-y-1 px-3 py-2">
          {Array.from({ length: 9 }, (_, index) => (
            <div key={index} className={`flex h-[2.625rem] items-center gap-3 rounded-[0.85rem] ps-[0.95rem] ${index === 0 ? 'bg-white/[0.08]' : ''}`}>
              <div className={`h-[1.15rem] w-[1.15rem] shrink-0 rounded-md ${index === 0 ? 'bg-[#02CFF3]/70' : 'bg-white/15'}`} />
              <div className="yc-sb-label h-2.5 rounded-full bg-white/10" style={{ width: `${48 + ((index * 23) % 40)}%` }} />
            </div>
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-background/85 px-4 md:px-6" aria-hidden="true">
          <div className="flex flex-1 items-center gap-3">
            <div className="h-10 w-10 rounded-xl border border-border" />
            <div className="hidden h-11 w-full max-w-md rounded-2xl border border-border/70 bg-card sm:block" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-10 w-28 rounded-xl bg-muted/70" />
            <div className="h-10 w-10 rounded-full bg-muted/70" />
          </div>
        </header>
        <main className="flex-1 overflow-hidden p-4 md:p-6 2xl:p-8">
          <div className="mx-auto max-w-[1600px] space-y-4 motion-safe:animate-pulse" aria-hidden="true">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="h-24 rounded-2xl border border-border bg-card" />
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="h-[420px] rounded-2xl border border-border bg-card" />
              <div className="h-[420px] rounded-2xl border border-border bg-card" />
            </div>
          </div>
          <span role="status">
            {/* With no explicit dir, <html dir> picks the language before paint. */}
            {dir ? (
              <span className="sr-only">{en ? 'Restoring your clinic session' : 'جارٍ استعادة جلسة العيادة الآمنة'}</span>
            ) : (
              <>
                <span className="sr-only ltr:hidden">جارٍ استعادة جلسة العيادة الآمنة</span>
                <span className="sr-only rtl:hidden">Restoring your clinic session</span>
              </>
            )}
          </span>
        </main>
      </div>
    </div>
  )
}
