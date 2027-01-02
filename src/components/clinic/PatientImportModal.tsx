'use client'

import { useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, FileUp, Loader2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { downloadPatientImportTemplate } from '@/lib/excelExport'
import { IMPORT_BATCH_SIZE, IMPORT_MAX_ROWS, parsePatientSheet, type ParsedPatientSheet } from '@/lib/patient-import'
import { readSheetRows } from '@/lib/read-sheet'
import { serverMessage } from '@/lib/utils'

interface Props {
  slug: string
  open: boolean
  isRtl: boolean
  dir: 'rtl' | 'ltr'
  onClose: () => void
  /** Called after at least one patient was saved. */
  onImported: () => void
}

/** Brings the clinic's old patient list in from Excel: choose, check, save. */
export function PatientImportModal({ slug, open, isRtl, dir, onClose, onImported }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedPatientSheet | null>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [saved, setSaved] = useState<number | null>(null)
  const [result, setResult] = useState<{ created: number; existing: number } | null>(null)
  const saving = saved !== null && !result && !error
  const L = (ar: string, en: string) => (isRtl ? ar : en)

  const reset = () => { setParsed(null); setError(''); setSaved(null); setResult(null); setFileName('') }
  const close = () => { if (saving) return; reset(); onClose() }

  const choose = async (file: File | undefined) => {
    if (!file) return
    reset()
    setFileName(file.name)
    setReading(true)
    try {
      const sheet = parsePatientSheet(await readSheetRows(file))
      if (sheet.missingColumns.length) {
        setError(L(
          `مش لاقيين عمود ${sheet.missingColumns.map((c) => (c === 'name' ? '"اسم المريض"' : '"رقم الهاتف"')).join(' وعمود ')}. نزّل النموذج وحط بياناتك فيه.`,
          `No ${sheet.missingColumns.map((c) => (c === 'name' ? '"Patient name"' : '"Phone"')).join(' or ')} column found. Download the template and put your data in it.`,
        ))
      } else if (sheet.rows.length > IMPORT_MAX_ROWS) {
        setError(L('الملف فيه أكتر من 10,000 مريض. قسّمه على ملفين.', 'The file has more than 10,000 patients. Split it into two files.'))
      } else setParsed(sheet)
    } catch (e) {
      const code = e instanceof Error ? e.message : ''
      setError(code === 'UNSUPPORTED_SHEET'
        ? L('اختار ملف Excel بصيغة .xlsx أو CSV. لو الملف .xls افتحه واحفظه .xlsx.', 'Choose an .xlsx or CSV file. Save old .xls files as .xlsx first.')
        : code === 'SHEET_TOO_LARGE'
          ? L('الملف أكبر من 8 ميجا. قسّمه على ملفين.', 'The file is larger than 8 MB. Split it into two files.')
          : L('الملف مش بيتقري. افتحه في Excel واحفظه .xlsx وجرّب تاني.', 'The file cannot be read. Open it in Excel, save it as .xlsx and try again.'))
    } finally {
      setReading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const save = async () => {
    if (!parsed?.rows.length) return
    setError('')
    setSaved(0)
    const total = { created: 0, existing: 0 }
    try {
      for (let i = 0; i < parsed.rows.length; i += IMPORT_BATCH_SIZE) {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/import`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: parsed.rows.slice(i, i + IMPORT_BATCH_SIZE) }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.success) throw new Error(serverMessage(data.error, isRtl) || '')
        total.created += Number(data.created) || 0
        total.existing += Number(data.existing) || 0
        setSaved(Math.min(parsed.rows.length, i + IMPORT_BATCH_SIZE))
      }
      setResult(total)
    } catch (e) {
      const reason = e instanceof Error && e.message ? e.message : L('الاتصال اتقطع.', 'The connection was lost.')
      setError(L(
        `${reason} اتحفظ ${total.created} مريض. دوس "احفظ" تاني ومحدش هيتكرر.`,
        `${reason} ${total.created} patients were saved. Press Save again; nobody will be added twice.`,
      ))
    } finally {
      if (total.created) onImported()
    }
  }

  const problemText = (p: 'name' | 'phone') => (p === 'name' ? L('الاسم ناقص', 'missing name') : L('رقم الهاتف ناقص أو غلط', 'missing or wrong phone'))

  return (
    <Modal open={open} onClose={close} dismissible={!saving} dir={dir} size="md">
      <ModalHeader
        icon={<FileUp className="h-5 w-5" />}
        title={L('نقل المرضى القدام', 'Bring in your old patients')}
        description={L('من ملف Excel فيه الاسم ورقم الهاتف. السن ورقم الملف القديم والملاحظات اختياري.', 'From an Excel file with name and phone. Age, old file number and notes are optional.')}
      />
      <ModalBody className="space-y-4">
        <input ref={inputRef} type="file" accept=".xlsx,.csv" className="sr-only" tabIndex={-1} aria-label={L('ملف المرضى', 'Patients file')} onChange={(e) => void choose(e.target.files?.[0])} />

        {result ? (
          <div role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-foreground">
            <p className="flex items-center gap-2 font-black"><CheckCircle2 className="h-5 w-5 text-emerald-600" />{L(`اتنقل ${result.created} مريض`, `${result.created} patients added`)}</p>
            {result.existing > 0 && <p className="mt-1 text-xs text-muted-foreground">{L(`${result.existing} ليهم ملف عندك بالفعل، فسبناهم زي ما هم.`, `${result.existing} already had a file, so they were left as they are.`)}</p>}
          </div>
        ) : (
          <>
            <button type="button" disabled={reading || saving} onClick={() => inputRef.current?.click()}
              className="motion-press flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-secondary/40 p-4 text-sm font-bold text-foreground hover:border-primary disabled:opacity-60">
              {reading ? <Loader2 className="h-6 w-6 animate-spin text-primary" /> : <Upload className="h-6 w-6 text-primary" />}
              <span dir="auto">{fileName || L('اختار ملف المرضى', 'Choose the patients file')}</span>
            </button>
            <button type="button" onClick={() => void downloadPatientImportTemplate(isRtl)} className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-primary hover:underline">
              <Download className="h-4 w-4" />{L('نزّل نموذج جاهز', 'Download a ready template')}
            </button>
          </>
        )}

        {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-bold text-rose-700 dark:text-rose-300"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}

        {parsed && !result && (
          <div className="space-y-3">
            <p className="text-sm font-black text-foreground">{L(`${parsed.rows.length} مريض جاهزين للنقل`, `${parsed.rows.length} patients ready`)}</p>
            {parsed.rows.length > 0 && (
              <ul className="divide-y divide-border rounded-xl border border-border text-xs">
                {parsed.rows.slice(0, 3).map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span dir="auto" className="truncate font-bold">{r.name}</span>
                    <span dir="ltr" className="font-mono text-muted-foreground">{r.phone}</span>
                  </li>
                ))}
              </ul>
            )}
            {parsed.duplicates > 0 && <p className="text-xs text-muted-foreground">{L(`${parsed.duplicates} صف مكرر في الملف، هيتنقل مرة واحدة.`, `${parsed.duplicates} repeated rows will be added once.`)}</p>}
            {parsed.rejected.length > 0 && (
              <details className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                <summary className="cursor-pointer font-bold text-amber-800 dark:text-amber-200">{L(`${parsed.rejected.length} صف مش هيتنقل`, `${parsed.rejected.length} rows will be skipped`)}</summary>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                  {parsed.rejected.slice(0, 200).map((r) => <li key={r.row}>{L(`صف ${r.row}: `, `Row ${r.row}: `)}{problemText(r.problem)}</li>)}
                </ul>
              </details>
            )}
            {saved !== null && (
              <div>
                <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={parsed.rows.length} aria-valuenow={saved}>
                  <div className="h-full bg-primary" style={{ width: `${(saved / Math.max(1, parsed.rows.length)) * 100}%` }} />
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">{L(`${saved} من ${parsed.rows.length}`, `${saved} of ${parsed.rows.length}`)}</p>
              </div>
            )}
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="outline" onClick={close} disabled={saving} className="h-11 rounded-xl px-5 font-bold">{result ? L('تمام', 'Done') : L('إلغاء', 'Cancel')}</Button>
        {!result && (
          <Button type="button" onClick={() => void save()} disabled={!parsed?.rows.length || saving} className="yalla-gradient-btn h-11 rounded-xl px-5 font-bold text-white">
            {saving && <Loader2 className="me-1.5 h-4 w-4 animate-spin" />}{saving ? L('بننقل المرضى...', 'Adding patients...') : L('احفظ المرضى', 'Save patients')}
          </Button>
        )}
      </ModalFooter>
    </Modal>
  )
}
