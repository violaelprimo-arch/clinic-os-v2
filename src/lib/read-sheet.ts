import { parseCsvText } from '@/lib/doctor-campaigns'

export const SHEET_MAX_BYTES = 8 * 1024 * 1024

/** Reads an .xlsx or .csv file in the browser. Nothing is uploaded here. */
export async function readSheetRows(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase()
  if (!/\.(xlsx|csv|txt)$/.test(lower)) throw new Error('UNSUPPORTED_SHEET')
  if (file.size > SHEET_MAX_BYTES) throw new Error('SHEET_TOO_LARGE')
  if (!lower.endsWith('.xlsx')) return parseCsvText(await file.text())
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const ws = wb.worksheets.find((w) => w.rowCount > 0)
  const rows: string[][] = []
  ws?.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = []
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const v = cell.value as unknown
      // Numbers keep all digits (cell.text may show 1.01E+10).
      cells[col - 1] = v instanceof Date ? v.toISOString().slice(0, 10)
        : typeof v === 'number' ? String(v)
          : String(cell.text ?? '')
    })
    rows.push(Array.from(cells, (c) => c ?? ''))
  })
  return rows
}
