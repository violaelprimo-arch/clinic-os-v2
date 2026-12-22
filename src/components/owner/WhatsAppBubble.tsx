import { parseWhatsAppPreviewLine } from '@/lib/clinic-message-templates'

/** How a message looks inside WhatsApp (bold and links). */
export function WhatsAppBubble({ text, isRtl }: { text: string; isRtl: boolean }) {
  return (
    <div className="rounded-2xl bg-[#E9F3EC] p-3 dark:bg-[#0B2A22]">
      <div className="ms-auto max-w-[92%] rounded-xl rounded-se-sm bg-white px-3 py-2 text-[0.8125rem] leading-relaxed text-slate-800 shadow-sm dark:bg-[#123C30] dark:text-slate-100" dir="auto">
        {text.split('\n').map((line, i) => (
          <p key={i} className="min-h-[1em] whitespace-pre-wrap break-words">
            {parseWhatsAppPreviewLine(line).map((seg, j) =>
              seg.type === 'bold' ? <strong key={j}>{seg.value}</strong>
                : seg.type === 'link' ? <span key={j} className="text-sky-600 underline">{seg.value}</span>
                  : <span key={j}>{seg.value}</span>,
            )}
          </p>
        ))}
        <span className="mt-1 block text-end text-[0.625rem] text-slate-400">{isRtl ? 'معاينة' : 'Preview'}</span>
      </div>
    </div>
  )
}
