import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'

export type QrEventSummary = {
  id: string
  name: string
  event_date?: string | null
  location?: string | null
  status: 'draft' | 'active' | 'archived'
  portal_slug?: string | null
  public_slug?: string | null
}

type QrMode = 'checkin' | 'portal'

function resolveSlug(event: QrEventSummary): string {
  return event.public_slug?.trim() || event.portal_slug?.trim() || event.id
}

export function getPublicCheckinUrl(event: QrEventSummary): string {
  return `${window.location.origin}/event/${encodeURIComponent(resolveSlug(event))}/checkin`
}

export function getPublicPortalCheckinUrl(event: QrEventSummary): string {
  return `${window.location.origin}/event/${encodeURIComponent(resolveSlug(event))}/portal`
}

export default function EventQrModal({
  event,
  onClose,
}: {
  event: QrEventSummary
  onClose: () => void
}) {
  const [mode, setMode] = useState<QrMode>('portal')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)

  const targetUrl =
    mode === 'checkin' ? getPublicCheckinUrl(event) : getPublicPortalCheckinUrl(event)

  const qrSvgId = mode === 'checkin' ? 'event-checkin-qr-svg' : 'event-portal-qr-svg'

  async function handleCopy() {
    setError('')
    try {
      await navigator.clipboard.writeText(targetUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      const input = document.createElement('textarea')
      input.value = targetUrl
      input.setAttribute('readonly', '')
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      const ok = document.execCommand('copy')
      input.remove()
      if (ok) {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2200)
      } else {
        setError('Link tidak dapat disalin otomatis. Silakan salin manual.')
      }
    }
  }

  function handleOpenForm() {
    if (event.status !== 'active') {
      setError('Event harus berstatus Aktif agar tamu dapat membuka halaman publik ini.')
      return
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer')
  }

  async function handleDownloadPng() {
    setError('')
    setDownloading(true)
    try {
      const svgEl = document.getElementById(qrSvgId)
      if (!svgEl) throw new Error('Elemen QR tidak ditemukan.')

      const serializer = new XMLSerializer()
      const svgString = serializer.serializeToString(svgEl)
      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
      const svgUrl = URL.createObjectURL(svgBlob)

      try {
        const qrImg = new Image()
        await new Promise<void>((resolve, reject) => {
          qrImg.onload = () => resolve()
          qrImg.onerror = () => reject(new Error('Gagal merender QR Code.'))
          qrImg.src = svgUrl
        })

        const width = 1200
        const height = 1500
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas tidak tersedia.')

        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)

        // Header banner hijau emerald
        ctx.fillStyle = mode === 'portal' ? '#0f5f3d' : '#168456'
        ctx.fillRect(0, 0, width, 240)

        ctx.fillStyle = '#d1fae5'
        ctx.font = 'bold 28px Inter, system-ui, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(
          mode === 'portal' ? 'PORTAL CHECK-IN TAMU TERDAFTAR' : 'REGISTRASI & CHECK-IN TAMU BARU',
          width / 2,
          90
        )

        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 46px Inter, system-ui, sans-serif'
        const displayName = event.name.length > 36 ? `${event.name.slice(0, 33)}...` : event.name
        ctx.fillText(displayName, width / 2, 165)

        const metaParts: string[] = []
        if (event.event_date) {
          metaParts.push(
            new Date(`${event.event_date}T00:00:00`).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })
          )
        }
        if (event.location) metaParts.push(event.location)
        if (metaParts.length > 0) {
          ctx.fillStyle = '#475569'
          ctx.font = '500 28px Inter, system-ui, sans-serif'
          ctx.fillText(metaParts.join('  •  '), width / 2, 315)
        }

        const qrSize = 760
        const qrX = (width - qrSize) / 2
        const qrY = 380
        ctx.strokeStyle = '#d1fae5'
        ctx.lineWidth = 8
        ctx.strokeRect(qrX - 30, qrY - 30, qrSize + 60, qrSize + 60)

        ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize)

        ctx.fillStyle = '#172b4d'
        ctx.font = 'bold 34px Inter, system-ui, sans-serif'
        ctx.fillText(
          mode === 'portal'
            ? 'Scan QR untuk Cari Nama & Check-in Mandiri'
            : 'Scan QR Code untuk Registrasi & Check-in',
          width / 2,
          1265
        )

        ctx.fillStyle = '#64748b'
        ctx.font = '400 24px Inter, system-ui, sans-serif'
        ctx.fillText(targetUrl, width / 2, 1320)

        ctx.fillStyle = '#168456'
        ctx.font = 'bold 24px Inter, system-ui, sans-serif'
        ctx.fillText('EventCheckRijan', width / 2, 1420)

        const pngUrl = canvas.toDataURL('image/png')
        const link = document.createElement('a')
        const safeName = event.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event'
        link.href = pngUrl
        link.download = `qr-${mode === 'portal' ? 'portal-tamu' : 'registrasi'}-${safeName}.png`
        link.click()
      } finally {
        URL.revokeObjectURL(svgUrl)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh QR Code.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="qr-modal-title">
      <div className="modal qr-tamu-modal" style={{ width: 'min(100%, 540px)' }}>
        <div className="modal-head">
          <div>
            <h2 id="qr-modal-title">QR Tamu — {event.name}</h2>
            <p>Pilih QR Portal Check-in untuk tamu terdaftar atau QR Registrasi Baru.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup">
            <X size={18} />
          </button>
        </div>

        <div className="qr-mode-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'portal'}
            className={`qr-mode-tab ${mode === 'portal' ? 'is-active' : ''}`}
            onClick={() => {
              setMode('portal')
              setCopied(false)
              setError('')
            }}
          >
            <UserCheck size={15} />
            <span>QR Portal Tamu Terdaftar</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'checkin'}
            className={`qr-mode-tab ${mode === 'checkin' ? 'is-active' : ''}`}
            onClick={() => {
              setMode('checkin')
              setCopied(false)
              setError('')
            }}
          >
            <UserPlus size={15} />
            <span>QR Registrasi Baru</span>
          </button>
        </div>

        {event.status !== 'active' && (
          <div className="events-message events-error" style={{ marginBottom: 14 }}>
            Event ini berstatus <strong>{event.status}</strong>. Aktifkan event agar tamu dapat mengakses halaman ini.
          </div>
        )}

        {error && (
          <div className="events-message events-error" style={{ marginBottom: 14 }}>
            {error}
          </div>
        )}

        <div className="qr-tamu-preview-box">
          <div className="qr-tamu-badge">
            <QrCode size={14} />
            {mode === 'portal' ? 'PORTAL CHECK-IN PRIVAT' : 'FORM REGISTRASI BARU'}
          </div>
          <p className="qr-tamu-desc">
            {mode === 'portal'
              ? 'Dipakai tamu yang sudah terdaftar (Excel / sudah daftar) untuk cari nama & check-in mandiri.'
              : 'Dipakai tamu baru untuk mengisi form dinamis dan langsung tercatat hadir.'}
          </p>
          <div className="invite-qr">
            <QRCodeSVG
              id={qrSvgId}
              value={targetUrl}
              size={205}
              level="H"
              includeMargin
            />
          </div>
          <p className="qr-tamu-url" title={targetUrl}>{targetUrl}</p>
        </div>

        <div className="qr-tamu-actions">
          <button type="button" className="action-pill action-pill--info action-pill--lg" onClick={() => void handleCopy()}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Link Tersalin' : 'Copy Link'}
          </button>

          <button
            type="button"
            className="action-pill action-pill--soft action-pill--lg"
            onClick={handleOpenForm}
            disabled={event.status !== 'active'}
          >
            <ExternalLink size={15} /> {mode === 'portal' ? 'Buka Portal' : 'Buka Form'}
          </button>

          <button
            type="button"
            className="action-pill action-pill--primary action-pill--lg"
            onClick={() => void handleDownloadPng()}
            disabled={downloading}
          >
            <Download size={15} /> {downloading ? 'Menyiapkan...' : 'Download QR (PNG)'}
          </button>
        </div>
      </div>
    </div>
  )
}
