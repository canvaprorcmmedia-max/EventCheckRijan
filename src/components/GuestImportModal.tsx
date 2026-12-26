import { useState } from 'react'
import ExcelJS from 'exceljs'
import { Download, FileSpreadsheet, Upload, X, CheckCircle2, AlertCircle } from 'lucide-react'
import {
  importGuestsToEvent,
  type GuestImportRow
} from '../lib/guestService'

type Props = {
  eventId: string
  existingGuests: {
    name: string
    invitationCode: string
  }[]
  onClose: () => void
  onImported: () => Promise<void>
}

const KNOWN_HEADER_KEY_MAP: Record<string, string> = {
  'no': 'no',
  'no asal': 'no_asal',
  'no. asal': 'no_asal',
  'sumber data': 'sumber_data',
  'nama': 'nama',
  'nama tamu': 'nama',
  'nama lengkap': 'nama',
  "duf'ah": 'dufah',
  'dufah': 'dufah',
  'almamater': 'almamater',
  'instansi': 'instansi',
  'kab./kota': 'kab_kota',
  'kab/kota': 'kab_kota',
  'kota': 'kab_kota',
  'alamat lengkap': 'alamat_lengkap',
  'alamat': 'alamat_lengkap',
  'ttl': 'ttl',
  'no. telepon': 'no_telepon',
  'no telepon': 'no_telepon',
  'no. hp': 'no_telepon',
  'no hp': 'no_telepon',
  'no whatsapp': 'no_telepon',
  'donasi multaqo (rb)': 'donasi_multaqo',
  'donasi multaqo': 'donasi_multaqo',
  'kta (rb)': 'kta',
  'kta': 'kta',
  'foto kta': 'foto_kta',
  'kategori': 'kategori',
  'kelompok tamu': 'kelompok_tamu',
}

function normalizeHeaderKey(rawHeader: string): string {
  const lower = rawHeader.trim().toLowerCase().replace(/\s+/g, ' ')
  if (KNOWN_HEADER_KEY_MAP[lower]) return KNOWN_HEADER_KEY_MAP[lower]
  return lower
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'kolom'
}

function cellToString(cell: ExcelJS.Cell): string {
  const val = cell.value
  if (val === null || val === undefined) return ''
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text.trim()
    if ('result' in val && val.result !== undefined && val.result !== null) return String(val.result).trim()
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map(rt => rt.text || '').join('').trim()
    }
  }
  return (cell.text || String(val)).trim()
}

function parseCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

export default function GuestImportModal({
  eventId,
  existingGuests,
  onClose,
  onImported
}: Props) {
  const [rows, setRows] = useState<GuestImportRow[]>([])
  const [detectedColumns, setDetectedColumns] = useState<string[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [duplicateNote, setDuplicateNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [fileName, setFileName] = useState('')

  async function downloadTemplate() {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('DATA TAMU')

    sheet.columns = [
      { header: 'Nama Tamu', key: 'name', width: 30 },
      { header: 'Instansi', key: 'institution', width: 35 },
      { header: 'Kategori', key: 'category', width: 18 },
      { header: 'Kelompok Tamu', key: 'guestGroup', width: 25 }
    ]

    sheet.addRows([
      {
        name: 'KH. Ahmad Fauzi',
        institution: 'PP Riyadlul Jannah',
        category: 'VVIP',
        guestGroup: 'Pengasuh Pondok'
      },
      {
        name: 'Ahmad Fikri',
        institution: 'Alumni',
        category: 'Reguler',
        guestGroup: 'Alumni'
      }
    ])

    sheet.getRow(1).font = {
      bold: true,
      color: { argb: 'FFFFFFFF' }
    }
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14532D' }
    }
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    sheet.autoFilter = 'A1:D1'

    const categorySheet = workbook.addWorksheet('PETUNJUK')
    categorySheet.addRows([
      ['PETUNJUK PENGISIAN DATA TAMU'],
      ['Nama Tamu: wajib diisi'],
      ['Instansi: boleh dikosongkan'],
      ['Kategori: bebas diisi sesuai kebutuhan acara, contoh: VVIP, WISUDAWAN, DOSEN, PANITIA, ORANG TUA, atau nama lainnya.'],
      ['Kelompok Tamu: boleh dikosongkan'],
      ['Kategori tidak dibatasi daftar bawaan aplikasi.'],
      ['Anda juga dapat mengunggah file Excel kustom (seperti Data_Gabungan_Multaqo_Al_Ahgaff.xlsx) dengan kolom Nama di baris header mana saja.']
    ])

    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    })

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'Template_Data_Tamu_EventCheckRijan.xlsx'
    link.click()
    URL.revokeObjectURL(url)
  }

  function processMatrix(matrix: string[][]) {
    let headerRowIdx = -1
    const maxScan = Math.min(matrix.length, 20)

    for (let r = 0; r < maxScan; r++) {
      const normalizedCells = matrix[r].map(c => normalizeHeaderKey(c))
      if (normalizedCells.includes('nama')) {
        headerRowIdx = r
        break
      }
    }

    if (headerRowIdx === -1) {
      setErrors([
        'Baris header dengan kolom "Nama" atau "Nama Tamu" tidak ditemukan pada 20 baris pertama.'
      ])
      return
    }

    const rawHeaders = matrix[headerRowIdx]
    const mappedKeys = rawHeaders.map(h => normalizeHeaderKey(h))
    const colLabels = rawHeaders.map((h, i) => h.trim() || `Kolom ${i + 1}`)

    const nameIdx = mappedKeys.indexOf('nama')
    const instIdx = mappedKeys.findIndex(k => k === 'almamater' || k === 'instansi')
    const catIdx = mappedKeys.findIndex(k => k === 'kategori' || k === 'sumber_data')
    const groupIdx = mappedKeys.findIndex(k => k === 'kelompok_tamu' || k === 'dufah')

    const imported: GuestImportRow[] = []
    const validationErrors: string[] = []
    const existingSet = new Set(existingGuests.map(g => g.name.trim().toLowerCase()))
    const seenInFile = new Set<string>()
    let duplicateCount = 0

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const rowValues = matrix[r]
      const hasAnyValue = rowValues.some(v => v.trim() !== '')
      if (!hasAnyValue) continue

      const name = (rowValues[nameIdx] || '').trim()
      if (!name) {
        continue
      }

      const institution = instIdx >= 0 ? (rowValues[instIdx] || '').trim() : ''
      const category = (catIdx >= 0 ? (rowValues[catIdx] || '').trim() : '') || 'Reguler'
      const guestGroup = groupIdx >= 0 ? (rowValues[groupIdx] || '').trim() : ''

      const customResponses: Record<string, unknown> = {}
      for (let c = 0; c < mappedKeys.length; c++) {
        const key = mappedKeys[c]
        const val = (rowValues[c] || '').trim()
        if (!val) continue
        if (key === 'no' || key === 'nama') continue
        customResponses[key] = val
      }

      const lowerName = name.toLowerCase()
      if (existingSet.has(lowerName) || seenInFile.has(lowerName)) {
        duplicateCount++
      }
      seenInFile.add(lowerName)

      imported.push({
        name,
        institution,
        category,
        guestGroup,
        customResponses,
      })
    }

    if (duplicateCount > 0) {
      setDuplicateNote(
        `Catatan: terdapat ${duplicateCount} nama yang sama dengan data yang sudah ada/di dalam file. Data tetap dapat diimpor; di QR Portal tamu dengan nama sama akan diminta konfirmasi Kab./Kota atau Almamater.`
      )
    }

    setDetectedColumns(colLabels.filter(Boolean))
    setRows(imported)
    setErrors(validationErrors)

    if (!imported.length && !validationErrors.length) {
      setErrors(['Tidak ditemukan data tamu yang valid setelah baris header.'])
    }
  }

  async function handleFile(file?: File) {
    if (!file) return

    setRows([])
    setDetectedColumns([])
    setErrors([])
    setDuplicateNote('')
    setMessage('')
    setFileName(file.name)

    const lowerName = file.name.toLowerCase()
    const isXlsx = lowerName.endsWith('.xlsx')
    const isCsv = lowerName.endsWith('.csv')

    if (!isXlsx && !isCsv) {
      setErrors(['Gunakan file Excel (.xlsx) atau CSV (.csv).'])
      return
    }

    try {
      if (isCsv) {
        const text = await file.text()
        const lines = text.split(/\r?\n/).filter(l => l.trim() !== '')
        const matrix = lines.map(parseCsvLine)
        processMatrix(matrix)
        return
      }

      const workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(await file.arrayBuffer())

      const sheet = workbook.getWorksheet('DATA TAMU') || workbook.worksheets[0]

      if (!sheet) {
        setErrors(['Worksheet tidak ditemukan pada file Excel.'])
        return
      }

      const matrix: string[][] = []
      const colCount = Math.max(sheet.columnCount || 0, 15)

      sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        while (matrix.length < rowNumber - 1) {
          matrix.push([])
        }
        const cells: string[] = []
        for (let c = 1; c <= colCount; c++) {
          cells.push(cellToString(row.getCell(c)))
        }
        matrix.push(cells)
      })

      processMatrix(matrix)
    } catch (error) {
      console.error(error)
      setErrors(['File gagal dibaca. Pastikan format .xlsx atau .csv valid.'])
    }
  }

  async function confirmImport() {
    if (!rows.length || errors.length) return

    setLoading(true)
    setMessage('')

    try {
      await importGuestsToEvent(eventId, rows)
      await onImported()
      setMessage(`${rows.length} tamu berhasil diimpor ke Supabase.`)
      setRows([])
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Import gagal dilakukan.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
     <section className="panel guest-import-panel">
        <div className="modal-header">
          <div>
            <h2>Import Excel / CSV Data Tamu</h2>
            <p>Mendukung template EventCheckRijan maupun file Excel peserta kustom (auto-deteksi baris header Nama).</p>
          </div>
          <button className="icon-button" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <button className="btn-secondary" onClick={() => void downloadTemplate()}>
            <Download size={16} /> Download Template Excel
          </button>

          <label className="btn-primary" style={{ cursor: 'pointer' }}>
            <Upload size={16} /> Pilih File Excel / CSV
            <input
              type="file"
              accept=".xlsx,.csv"
              hidden
              onChange={event => void handleFile(event.target.files?.[0])}
            />
          </label>
        </div>

        {fileName && (
          <p style={{ fontSize: 12, color: '#475569', marginBottom: 8 }}>
            File: <strong>{fileName}</strong>
            {detectedColumns.length > 0 && ` · ${detectedColumns.length} kolom terdeteksi`}
          </p>
        )}

        {duplicateNote && (
          <div className="notice" style={{ background: '#fffbeb', borderColor: '#fde68a', color: '#92400e', marginBottom: 10 }}>
            <AlertCircle size={17} />
            <span>{duplicateNote}</span>
          </div>
        )}

        {errors.length > 0 && (
          <div className="notice notice-error">
            <AlertCircle size={17} />
            <div>
              <strong>Periksa data berikut:</strong>
              {errors.map((error, index) => (
                <p key={index}>{error}</p>
              ))}
            </div>
          </div>
        )}

        {message && (
          <div className="notice">
            <CheckCircle2 size={17} /> {message}
          </div>
        )}

        <div className="panel" style={{ marginTop: 15, padding: 12 }}>
          <div className="panel-heading">
            <div>
              <h3><FileSpreadsheet size={17} /> Preview Data Tamu</h3>
              <p>{rows.length} data siap diimpor (menampilkan maksimal 50 baris pertama di preview)</p>
            </div>
          </div>

          <div style={{ maxHeight: 300, overflow: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Almamater / Instansi</th>
                  <th>Duf&apos;ah / Kelompok</th>
                  <th>Kab./Kota</th>
                  <th>Kategori / Sumber</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 50).map((guest, index) => (
                  <tr key={index}>
                    <td>{guest.name}</td>
                    <td>{guest.institution || '—'}</td>
                    <td>{String(guest.customResponses?.dufah || guest.guestGroup || '—')}</td>
                    <td>{String(guest.customResponses?.kab_kota || '—')}</td>
                    <td>{guest.category}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {!rows.length && (
              <p style={{ padding: 20, textAlign: 'center' }}>
                Belum ada data untuk ditampilkan.
              </p>
            )}
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Batal
          </button>
          <button
            className="btn-primary"
            disabled={!rows.length || errors.length > 0 || loading}
            onClick={() => void confirmImport()}
          >
            {loading ? 'Menyimpan...' : `Konfirmasi Import (${rows.length})`}
          </button>
        </div>
  </section>
  )
}
