'use client'

import { use } from 'react'
import dynamic from 'next/dynamic'

// Keep the doctor workspace geometry steady while its heavy medical controls
// load. Never show fake appointment counts or a second full-screen spinner.
function DoctorWorkspacePlaceholder() {
  return (
    <div dir="rtl" aria-busy="true" className="mx-auto max-w-[1600px] space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="h-36 rounded-3xl bg-gradient-to-l from-[#1369c7] to-[#0a284f]" aria-hidden="true" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="h-[70px] rounded-2xl border border-border bg-card" />
        ))}
      </div>
      <div className="h-20 rounded-2xl border border-border bg-card" aria-hidden="true" />
      <div className="grid gap-4 lg:grid-cols-12" aria-hidden="true">
        <div className="h-80 rounded-2xl border border-border bg-card lg:col-span-9" />
        <div className="h-80 rounded-2xl border border-border bg-card lg:col-span-3" />
      </div>
      <span role="status" className="sr-only">جارٍ تجهيز واجهة الطبيب</span>
    </div>
  )
}

const DoctorWorkspaceClient = dynamic(() => import('./DoctorWorkspaceClient'), {
  ssr: false,
  loading: () => <DoctorWorkspacePlaceholder />,
})

export default function DoctorWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = use(params)
  return <DoctorWorkspaceClient slug={slug} />
}
