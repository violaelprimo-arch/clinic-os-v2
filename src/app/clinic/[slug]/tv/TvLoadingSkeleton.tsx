import React from 'react'

/** Same shape as the loaded screen: call panel on the right third, media on the left. */
export function TvLoadingSkeleton() {
  const bar = 'rounded-2xl bg-slate-100 motion-safe:animate-pulse'
  return (
    <div dir="ltr" className="grid h-dvh w-full select-none grid-cols-3 bg-white" aria-busy="true">
      <div className="col-span-2 flex flex-col gap-6 p-[2.5vw]">
        <div className="flex items-center gap-4">
          <div className={`h-16 w-16 ${bar}`} />
          <div className="space-y-2">
            <div className={`h-6 w-48 ${bar}`} />
            <div className={`h-4 w-28 ${bar}`} />
          </div>
        </div>
        <div className={`flex-1 ${bar}`} />
        <div className={`h-24 ${bar}`} />
      </div>
      <div className="flex flex-col gap-6 bg-slate-200 p-[2.5vw]">
        <div className="mt-10 h-1/3 rounded-3xl bg-white motion-safe:animate-pulse" />
        <div className="h-16 rounded-2xl bg-white/60" />
        <div className="mt-auto h-1/4 rounded-2xl bg-white/40" />
      </div>
    </div>
  )
}
