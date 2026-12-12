'use client'

/**
 * Stable, data-free admin chrome while the server validates the clinic session.
 * Preserves the actual dashboard geometry instead of flashing a full-screen
 * spinner or displaying made-up patient figures. No confidential data is cached.
 */
export function ClinicAdminBootShell({ dir }: { dir: 'rtl' | 'ltr' | string }) {
  return (
    <div
      dir={dir}
      aria-busy="true"
      aria-label="جارٍ التحقق من جلسة العيادة"
      className="flex h-screen w-full overflow-hidden bg-[#f5f9ff] text-[#0a2545] dark:bg-[#061226] dark:text-white"
    >
      <aside className="hidden lg:flex w-68 shrink-0 flex-col border-s border-[#dce7f4] bg-white dark:border-white/10 dark:bg-[#081226]">
        <div className="flex h-16 items-center gap-3 border-b border-[#e0eaf7] px-5 dark:border-white/10">
          <img src="/brand/yalla-clinic/app-icon.webp" alt="" className="h-9 w-9 rounded-xl object-contain" />
          <span className="font-bold tracking-tight text-[#0b4d92] dark:text-[#66d7ff]">Yalla Clinic</span>
        </div>
        <div className="flex items-center gap-3 border-b border-[#e0eaf7] p-4 dark:border-white/10">
          <div className="h-11 w-11 rounded-full bg-[#e8f2fc] dark:bg-white/10" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3 w-28 rounded-full bg-[#e1eaf6] dark:bg-white/10" />
            <div className="h-2 w-20 rounded-full bg-[#edf3fb] dark:bg-white/5" />
          </div>
        </div>
        <div className="space-y-3 px-4 py-6" aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={index}
              className={`h-10 rounded-xl ${index === 1 ? 'bg-[#e9f2ff] dark:bg-[#1260aa]/25' : 'bg-[#f5f8fd] dark:bg-white/5'}`}
            />
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#dce7f4] bg-white px-5 dark:border-white/10 dark:bg-[#09182e]">
          <div className="flex items-center gap-2" aria-hidden="true">
            <div className="h-8 w-32 rounded-full bg-[#eff5fc] dark:bg-white/10" />
            <div className="h-8 w-20 rounded-full bg-[#eff5fc] dark:bg-white/10" />
          </div>
          <div className="h-8 w-36 rounded-full bg-[#eff5fc] dark:bg-white/10" aria-hidden="true" />
        </header>
        <main className="flex-1 overflow-auto p-4 sm:p-6">
          <div className="mx-auto max-w-[1600px] space-y-4">
            <div className="h-36 rounded-3xl bg-gradient-to-l from-[#1257ab] to-[#071f40] shadow-sm dark:from-[#124c92] dark:to-[#09162c]" aria-hidden="true" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7" aria-hidden="true">
              {Array.from({ length: 7 }, (_, index) => (
                <div key={index} className="h-20 rounded-2xl border border-[#e1e9f3] bg-white shadow-sm dark:border-white/10 dark:bg-[#101f39]" />
              ))}
            </div>
            <div className="h-14 rounded-2xl border border-[#e1e9f3] bg-white dark:border-white/10 dark:bg-[#101f39]" aria-hidden="true" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]" aria-hidden="true">
              <div className="h-64 rounded-2xl border border-[#e1e9f3] bg-white dark:border-white/10 dark:bg-[#101f39]" />
              <div className="h-64 rounded-2xl border border-[#e1e9f3] bg-white dark:border-white/10 dark:bg-[#101f39]" />
            </div>
          </div>
          <span className="sr-only" role="status">جارٍ استعادة جلسة العيادة الآمنة</span>
        </main>
      </div>
    </div>
  )
}
