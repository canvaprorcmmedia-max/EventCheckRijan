
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  MapPin,
  Plus,
  RefreshCw,
  CheckCircle2,
  Power,
  Archive,
  RotateCcw,
  Trash2,
  Copy,
  ExternalLink,
  Link2,
  QrCode,
  SlidersHorizontal
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import EventLogoManager from './EventLogoManager'
import EventQrModal from './EventQrModal'
import FormBuilderModal from './FormBuilderModal'

type EventItem = {
  id: string
  name: string
  description: string | null
  event_date: string | null
  location: string | null
  status: 'draft' | 'active' | 'archived'
  portal_slug: string
  public_slug?: string | null
  form_schema?: unknown
  created_at: string
}

export default function EventsPage({ onEventsChanged }: { onEventsChanged?: () => void | Promise<void> }) {
  const [events, setEvents] = useState<EventItem[]>([])
  const [eventLogos, setEventLogos] = useState<Record<string, { url: string; name: string }>>({})
  const [failedLogoIds, setFailedLogoIds] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [logoEventId, setLogoEventId] = useState<string | null>(null)
  const [qrEvent, setQrEvent] = useState<EventItem | null>(null)
  const [formBuilderEvent, setFormBuilderEvent] = useState<EventItem | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [location, setLocation] = useState('')

  const loadEvents = useCallback(async () => {
    setLoading(true)
    setError('')

    const { data, error } = await supabase
      .from('events')
      .select('id, name, description, event_date, location, status, portal_slug, public_slug, form_schema, created_at')
      .order('created_at', { ascending: false })

    if (error) {
      setError(`Gagal mengambil data acara: ${error.message}`)
      setEvents([])
      setEventLogos({})
    } else {
      const list = (data || []) as EventItem[]
      setEvents(list)
      setFailedLogoIds({})

      const ids = list.map(item => item.id)
      if (ids.length > 0) {
        const { data: assetData } = await supabase
          .from('event_branding_assets')
          .select('event_id, display_name, object_path')
          .in('event_id', ids)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })

        const map: Record<string, { url: string; name: string }> = {}
        for (const asset of assetData || []) {
          if (!map[asset.event_id]) {
            map[asset.event_id] = {
              url: supabase.storage.from('eventcheck-branding').getPublicUrl(asset.object_path).data.publicUrl,
              name: asset.display_name
            }
          }
        }
        setEventLogos(map)
      } else {
        setEventLogos({})
      }
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    void loadEvents()
  }, [loadEvents])

  async function handleCreateEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (!name.trim()) {
      setError('Nama acara wajib diisi.')
      return
    }

    setSaving(true)

    const { data: userData, error: userError } = await supabase.auth.getUser()

    if (userError || !userData.user) {
      setError('Sesi akun tidak ditemukan. Silakan login kembali.')
      setSaving(false)
      return
    }

    const { error: insertError } = await supabase
      .from('events')
      .insert({
        name: name.trim(),
        description: description.trim() || null,
        event_date: eventDate || null,
        location: location.trim() || null,
        status: 'draft',
        created_by: userData.user.id
      })

    if (insertError) {
      setError(`Acara gagal disimpan: ${insertError.message}`)
      setSaving(false)
      return
    }

    setName('')
    setDescription('')
    setEventDate('')
    setLocation('')
    setShowForm(false)
    setSuccess('Acara baru berhasil dibuat.')

    await loadEvents()
    setSaving(false)
  }

  async function handleActivateEvent(event: EventItem) {
    if (event.status !== 'draft') return

    const confirmation = `Aktifkan event "${event.name}"?\n\nEvent aktif lainnya akan tetap aktif.`

    if (!window.confirm(confirmation)) return

    setError('')
    setSuccess('')
    setProcessingId(event.id)

    const { error: activateError } = await supabase.rpc(
      'activate_event',
      { p_event_id: event.id }
    )

    if (activateError) {
      setError(`Gagal mengaktifkan acara: ${activateError.message}`)
    } else {
      setSuccess(`Event "${event.name}" sekarang aktif.`)
      await loadEvents()
      await onEventsChanged?.()
    }

    setProcessingId(null)
  }

  async function handleArchiveEvent(event: EventItem) {
    if (event.status === 'archived') return

    const confirmation = event.status === 'active'
      ? `Nonaktifkan event "${event.name}"?\n\nEvent akan masuk Arsip. Data tamu, QR, dan riwayat check-in tetap tersimpan.`
      : `Arsipkan event "${event.name}"?\n\nData event tetap tersimpan dan bisa diaktifkan kembali.`

    if (!window.confirm(confirmation)) return

    setError('')
    setSuccess('')
    setProcessingId(event.id)

    const { data, error: updateError } = await supabase
      .from('events')
      .update({ status: 'archived' })
      .eq('id', event.id)
      .select('id')

    if (updateError) {
      setError(`Gagal menonaktifkan event: ${updateError.message}`)
    } else if (!data || data.length === 0) {
      setError('Event tidak berhasil diubah. Periksa izin akun atau akses database.')
    } else {
      setSuccess(`Event "${event.name}" berhasil diarsipkan. Data tetap tersimpan.`)
      await loadEvents()
      await onEventsChanged?.()
    }

    setProcessingId(null)
  }

  async function handleRestoreEvent(event: EventItem) {
    if (event.status !== 'archived') return

    const confirmation = `Aktifkan kembali event "${event.name}"?\n\nEvent akan dikembalikan ke status Draft.`

    if (!window.confirm(confirmation)) return

    setError('')
    setSuccess('')
    setProcessingId(event.id)

    const { data, error: updateError } = await supabase
      .from('events')
      .update({ status: 'draft' })
      .eq('id', event.id)
      .eq('status', 'archived')
      .select('id')

    if (updateError) {
      setError(`Gagal mengaktifkan kembali event: ${updateError.message}`)
    } else if (!data || data.length === 0) {
      setError('Event tidak berhasil dipulihkan. Silakan muat ulang halaman.')
    } else {
      setSuccess(`Event "${event.name}" berhasil dikembalikan menjadi Draft.`)
      await loadEvents()
    }

    setProcessingId(null)
  }

  async function handleDeleteEvent(event: EventItem) {
    if (event.status === 'active') {
      setError('Event yang sedang Aktif tidak bisa dihapus. Arsipkan terlebih dahulu.')
      return
    }

    const confirmation = window.confirm(
      `PERINGATAN: HAPUS PERMANEN!\n\n` +
      `Apakah kamu yakin ingin menghapus event "${event.name}"?\n\n` +
      `Semua data berikut juga akan ikut terhapus:\n` +
      `- Data tamu\n` +
      `- Riwayat check-in\n` +
      `- Penugasan petugas\n` +
      `- Pengaturan warna dan logo event\n\n` +
      `Data yang sudah dihapus tidak bisa dipulihkan melalui aplikasi.\n\n` +
      `Tekan OK hanya jika kamu benar-benar yakin.`
    )

    if (!confirmation) return

    setError('')
    setSuccess('')
    setProcessingId(event.id)

    const { data, error: deleteError } = await supabase
      .from('events')
      .delete()
      .eq('id', event.id)
      .neq('status', 'active')
      .select('id')

    if (deleteError) {
      setError(`Gagal menghapus event: ${deleteError.message}`)
    } else if (!data || data.length === 0) {
      setError('Event tidak terhapus. Pastikan event bukan event Aktif dan akun memiliki izin.')
    } else {
      setSuccess(`Event "${event.name}" dan seluruh data terkait berhasil dihapus.`)
      await loadEvents()
    }

    setProcessingId(null)
  }

  function statusLabel(status: EventItem['status']) {
    if (status === 'active') return 'Aktif'
    if (status === 'archived') return 'Diarsipkan'
    return 'Draft'
  }

  function getPortalUrl(event: EventItem) {
    return `${window.location.origin}/portal/${encodeURIComponent(event.portal_slug)}`
  }

  async function handleCopyPortalLink(event: EventItem) {
    const url = getPortalUrl(event)
    setError('')
    setSuccess('')

    try {
      await navigator.clipboard.writeText(url)
      setSuccess(`Link Portal untuk "${event.name}" berhasil disalin.`)
    } catch {
      // Fallback untuk browser yang tidak memberikan izin Clipboard API.
      const input = document.createElement('textarea')
      input.value = url
      input.setAttribute('readonly', '')
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      const copied = document.execCommand('copy')
      input.remove()
      if (copied) setSuccess(`Link Portal untuk "${event.name}" berhasil disalin.`)
      else setError('Link belum dapat disalin otomatis. Silakan salin alamat yang ditampilkan.')
    }
  }

  function handleOpenPortal(event: EventItem) {
    if (event.status === 'archived') {
      setError('Acara yang diarsipkan tidak dapat membuka Portal Undangan. Pulihkan acara terlebih dahulu.')
      return
    }
    window.open(getPortalUrl(event), '_blank', 'noopener,noreferrer')
  }

  return (
    <section className="events-page">
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h3>Manajemen Event</h3>
            <p>Kelola seluruh acara dalam satu aplikasi.</p>
          </div>

          <div className="events-actions">
            <button
              className="btn-secondary"
              onClick={() => void loadEvents()}
              disabled={loading || processingId !== null}
            >
              <RefreshCw size={16} />
              Muat ulang
            </button>

            <button
              className="btn-primary"
              onClick={() => {
                setError('')
                setSuccess('')
                setShowForm(!showForm)
              }}
              disabled={saving || processingId !== null}
            >
              <Plus size={16} />
              Buat event
            </button>
          </div>
        </div>

        {error && <div className="events-message events-error">{error}</div>}
        {success && <div className="events-message events-success">{success}</div>}

        {showForm && (
          <form className="event-form" onSubmit={handleCreateEvent}>
            <h3>Buat acara baru</h3>

            <label className="form-label">Nama acara *</label>
            <input
              className="form-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Contoh: Wisuda ke-4"
              required
            />

            <label className="form-label">Deskripsi acara</label>
            <textarea
              className="form-input"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Keterangan singkat acara"
              rows={3}
            />

            <label className="form-label">Tanggal acara</label>
            <input
              className="form-input"
              type="date"
              value={eventDate}
              onChange={e => setEventDate(e.target.value)}
            />

            <label className="form-label">Lokasi acara</label>
            <input
              className="form-input"
              value={location}
              onChange={e => setLocation(e.target.value)}
              placeholder="Contoh: Aula Pondok Pesantren"
            />

            <p className="event-form-note">
              Acara baru akan dibuat dengan status Draft.
            </p>

            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowForm(false)}
                disabled={saving}
              >
                Batal
              </button>

              <button
                type="submit"
                className="btn-primary"
                disabled={saving || !name.trim()}
              >
                {saving ? 'Menyimpan...' : 'Simpan acara'}
              </button>
            </div>
          </form>
        )}

        <div className="events-list">
          {loading ? (
            <p className="events-empty">Memuat data acara...</p>
          ) : events.length === 0 ? (
            <div className="events-empty">
              <CalendarDays size={30} />
              <strong>Belum ada acara</strong>
              <span>Buat acara pertama untuk mulai menggunakan EventCheckRijan.</span>
            </div>
          ) : (
            events.map(event => {
              const isProcessing = processingId === event.id
              const anyProcessing = processingId !== null

              const eventLogo = eventLogos[event.id]
              const showEventLogo = Boolean(eventLogo?.url && !failedLogoIds[event.id])

              return (
                <article className="event-item" key={event.id}>
                  <div className={`event-item-icon ${showEventLogo ? 'event-item-icon--logo' : ''}`}>
                    {showEventLogo ? (
                      <img
                        src={eventLogo.url}
                        alt={eventLogo.name || `Logo ${event.name}`}
                        className="event-logo-icon-img"
                        onError={() => setFailedLogoIds(prev => ({ ...prev, [event.id]: true }))}
                      />
                    ) : (
                      <CalendarDays size={22} />
                    )}
                  </div>

                  <div className="event-item-info">
                    <strong>{event.name}</strong>

                    {event.description && <p>{event.description}</p>}

                    <div className="event-item-meta">
                      <span>
                        <CalendarDays size={14} />
                        {event.event_date
                          ? new Date(`${event.event_date}T00:00:00`).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric'
                            })
                          : 'Tanggal belum ditentukan'}
                      </span>

                      <span>
                        <MapPin size={14} />
                        {event.location || 'Lokasi belum ditentukan'}
                      </span>
                    </div>

                    <div className="event-extra-tools">
                      <button
                        type="button"
                        className="btn-secondary event-logo-toggle"
                        onClick={() => setLogoEventId(current => current === event.id ? null : event.id)}
                        aria-expanded={logoEventId === event.id}
                      >
                        {logoEventId === event.id ? 'Tutup logo event' : 'Kelola logo event'}
                      </button>

                      <button
                        type="button"
                        className="action-pill action-pill--primary"
                        onClick={() => setQrEvent(event)}
                      >
                        <QrCode size={14} /> QR Tamu
                      </button>

                      <button
                        type="button"
                        className="action-pill action-pill--info"
                        onClick={() => setFormBuilderEvent(event)}
                      >
                        <SlidersHorizontal size={14} /> Atur Form (Draf Isian)
                      </button>
                    </div>
                    {logoEventId === event.id && (
                      <EventLogoManager
                        eventId={event.id}
                        eventName={event.name}
                        onChanged={async () => {
                          await loadEvents()
                          await onEventsChanged?.()
                        }}
                      />
                    )}

                    <div className="event-portal-link">
                      <div className="event-portal-link-heading">
                        <Link2 size={14} />
                        <strong>Link Portal Undangan</strong>
                      </div>
                      <code title={getPortalUrl(event)}>{getPortalUrl(event)}</code>
                      <div className="event-portal-link-actions">
                        <button
                          type="button"
                          className="btn-secondary event-portal-btn"
                          onClick={() => void handleCopyPortalLink(event)}
                        >
                          <Copy size={14} /> Salin Link
                        </button>
                        <button
                          type="button"
                          className="btn-secondary event-portal-btn"
                          onClick={() => handleOpenPortal(event)}
                          disabled={event.status === 'archived'}
                        >
                          <ExternalLink size={14} /> Buka Portal
                        </button>
                      </div>
                      {event.status === 'archived' && (
                        <small>Acara diarsipkan — pulihkan acara untuk membuka portal.</small>
                      )}
                    </div>
                  </div>

                  <div className="event-item-controls">
                    <span className={`event-status status-${event.status}`}>
                      {statusLabel(event.status)}
                    </span>

                    {event.status === 'draft' && (
                      <button
                        className="btn-primary event-activate-btn"
                        onClick={() => void handleActivateEvent(event)}
                        disabled={anyProcessing}
                      >
                        <Power size={14} />
                        {isProcessing ? 'Memproses...' : 'Aktifkan Event'}
                      </button>
                    )}

                    {event.status === 'active' && (
                      <span className="event-active-label">
                        <CheckCircle2 size={15} />
                        Sedang dikelola
                      </span>
                    )}

                    {event.status === 'archived' && (
                      <span className="event-archived-label">
                        <Archive size={14} />
                        Arsip
                      </span>
                    )}

                    {event.status !== 'archived' && (
                      <button
                        className="btn-secondary event-action-btn"
                        onClick={() => void handleArchiveEvent(event)}
                        disabled={anyProcessing}
                      >
                        <Archive size={14} />
                        {isProcessing ? 'Memproses...' : 'Nonaktifkan'}
                      </button>
                    )}

                    {event.status === 'archived' && (
                      <button
                        className="btn-secondary event-action-btn"
                        onClick={() => void handleRestoreEvent(event)}
                        disabled={anyProcessing}
                      >
                        <RotateCcw size={14} />
                        {isProcessing ? 'Memproses...' : 'Aktifkan Kembali'}
                      </button>
                    )}

                    {event.status !== 'active' && (
                      <button
                        className="btn-secondary event-action-btn"
                        onClick={() => void handleDeleteEvent(event)}
                        disabled={anyProcessing}
                      >
                        <Trash2 size={14} />
                        {isProcessing ? 'Memproses...' : 'Hapus Permanen'}
                      </button>
                    )}
                  </div>
                </article>
              )
            })
          )}
        </div>
      </div>

      {qrEvent && (
        <EventQrModal
          event={qrEvent}
          onClose={() => setQrEvent(null)}
        />
      )}

      {formBuilderEvent && (
        <FormBuilderModal
          event={formBuilderEvent}
          onClose={() => setFormBuilderEvent(null)}
          onSaved={async () => {
            await loadEvents()
            await onEventsChanged?.()
          }}
        />
      )}
    </section>
  )
}
