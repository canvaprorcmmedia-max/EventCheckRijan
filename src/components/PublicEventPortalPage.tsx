import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  ShieldCheck,
  Ticket,
  UserPlus,
} from 'lucide-react'
import { supabase } from '../lib/supabase'

type PublicPortalEvent = {
  id: string
  name: string
  description: string | null
  event_date: string | null
  location: string | null
  status: 'draft' | 'active' | 'archived'
  public_slug?: string | null
  portal_slug?: string | null
}

type PortalGuestMatch = {
  id: string
  name: string
  almamater: string
  dufah: string
  kota: string
  status_checkin: string
  checked_in_at: string | null
  checkin_code: string
  already_checked_in?: boolean
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function extractPortalEventIdentifier(): string {
  const match = window.location.pathname.match(/^\/event\/([^/]+)\/portal\/?$/i)
  if (!match) return ''
  try {
    return decodeURIComponent(match[1]).trim()
  } catch {
    return match[1].trim()
  }
}

export default function PublicEventPortalPage() {
  const identifier = useMemo(() => extractPortalEventIdentifier(), [])
  const [event, setEvent] = useState<PublicPortalEvent | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [nameQuery, setNameQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [hasSearched, setHasSearched] = useState(false)

  const [matches, setMatches] = useState<PortalGuestMatch[]>([])
  const [selectedGuest, setSelectedGuest] = useState<PortalGuestMatch | null>(null)
  const [checkingIn, setCheckingIn] = useState(false)
  const [checkinError, setCheckinError] = useState('')

  useEffect(() => {
    let active = true
    async function loadEvent() {
      if (!identifier) {
        setLoadError('URL portal tidak valid.')
        setLoading(false)
        return
      }

      setLoading(true)
      setLoadError('')

      const escaped = identifier.replace(/,/g, '')
      const filter = UUID_REGEX.test(escaped)
        ? `id.eq.${escaped},public_slug.ilike.${escaped},portal_slug.ilike.${escaped}`
        : `public_slug.ilike.${escaped},portal_slug.ilike.${escaped}`

      const { data, error } = await supabase
        .from('events')
        .select('id, name, description, event_date, location, status, public_slug, portal_slug')
        .or(filter)
        .limit(1)
        .maybeSingle()

      if (!active) return

      if (error) {
        setLoadError('Gagal memuat informasi acara. Silakan coba lagi.')
        setEvent(null)
      } else if (!data) {
        setLoadError('Acara tidak ditemukan atau portal check-in belum dibuka.')
        setEvent(null)
      } else {
        setEvent(data as PublicPortalEvent)
      }
      setLoading(false)
    }

    void loadEvent()
    return () => {
      active = false
    }
  }, [identifier])

  const registrationUrl = useMemo(() => {
    const slug = event?.public_slug?.trim() || event?.portal_slug?.trim() || identifier
    return `/event/${encodeURIComponent(slug)}/checkin`
  }, [event, identifier])

  async function handleSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!event) return

    const trimmed = nameQuery.trim()
    setSearchError('')
    setCheckinError('')

    if (trimmed.length < 3) {
      setSearchError('Masukkan minimal 3 huruf dari nama lengkap Anda.')
      return
    }

    setSearching(true)
    setHasSearched(false)
    setMatches([])
    setSelectedGuest(null)

    const { data, error } = await supabase.rpc('portal_find_guest', {
      p_event_id: event.id,
      p_name_query: trimmed,
    })

    setSearching(false)
    setHasSearched(true)

    if (error) {
      setSearchError('Pencarian gagal diproses. Silakan coba lagi.')
      return
    }

    const list = Array.isArray(data) ? (data as PortalGuestMatch[]) : []
    setMatches(list)
    if (list.length === 1) {
      setSelectedGuest(list[0])
    }
  }

  async function handleConfirmCheckin() {
    if (!event || !selectedGuest) return
    setCheckinError('')
    setCheckingIn(true)

    const { data, error } = await supabase.rpc('portal_checkin_guest', {
      p_event_id: event.id,
      p_guest_id: selectedGuest.id,
    })

    setCheckingIn(false)

    if (error) {
      setCheckinError(error.message || 'Gagal memproses check-in. Silakan coba lagi.')
      return
    }

    if (data && typeof data === 'object') {
      setSelectedGuest(data as PortalGuestMatch)
    }
  }

  function handleResetSearch() {
    setNameQuery('')
    setMatches([])
    setSelectedGuest(null)
    setHasSearched(false)
    setSearchError('')
    setCheckinError('')
  }

  const formattedDate = event?.event_date
    ? new Date(`${event.event_date}T00:00:00`).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null

  return (
    <main className="public-checkin-page">
      <div className="public-checkin-card">
        <div className="public-invite-brand" style={{ marginBottom: 18 }}>
          <img src="/rijan-logo.png" alt="Logo EventCheckRijan" className="public-checkin-logo" />
          <span>EventCheckRijan</span>
        </div>

        {loading ? (
          <div className="public-checkin-state">
            <p>Memuat portal check-in acara...</p>
          </div>
        ) : loadError || !event ? (
          <div className="public-checkin-state public-checkin-error-box">
            <AlertCircle size={32} />
            <h2>Portal Tidak Tersedia</h2>
            <p>{loadError || 'Acara tidak ditemukan.'}</p>
          </div>
        ) : (
          <>
            <div className="public-checkin-event-head">
              <span className="public-invite-eyebrow">
                <ShieldCheck size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                PORTAL CHECK-IN TAMU TERDAFTAR
              </span>
              <h1>{event.name}</h1>
              {event.description && <p className="public-checkin-desc">{event.description}</p>}

              {(formattedDate || event.location) && (
                <div className="public-invite-meta" style={{ marginTop: 12 }}>
                  {formattedDate && (
                    <span>
                      <CalendarDays size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                      {formattedDate}
                    </span>
                  )}
                  {event.location && (
                    <span>
                      <MapPin size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                      {event.location}
                    </span>
                  )}
                </div>
              )}
            </div>

            {!selectedGuest && (
              <form className="portal-search-form" onSubmit={handleSearch} autoComplete="off">
                <label className="form-label" htmlFor="portal-name-input">
                  Cari Nama Anda
                </label>
                <div className="portal-search-input-wrap">
                  <Search size={17} />
                  <input
                    id="portal-name-input"
                    type="text"
                    value={nameQuery}
                    onChange={e => setNameQuery(e.target.value)}
                    placeholder="Ketik nama lengkap sesuai pendaftaran..."
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </div>
                <small className="fb-helper">
                  Pencarian bersifat privat. Masukkan minimal 3 huruf nama Anda.
                </small>

                {searchError && (
                  <div className="events-message events-error" style={{ marginTop: 10 }}>
                    {searchError}
                  </div>
                )}

                <button
                  type="submit"
                  className="btn-primary full public-checkin-submit"
                  disabled={searching}
                >
                  <Search size={16} />
                  {searching ? 'Mencari Data...' : 'Cari & Check-in'}
                </button>
              </form>
            )}

            {/* Tidak ditemukan */}
            {hasSearched && !searching && matches.length === 0 && !selectedGuest && (
              <div className="portal-not-found-box">
                <AlertCircle size={24} />
                <h3>Nama Tidak Ditemukan</h3>
                <p>
                  Nama tidak ditemukan. Silakan periksa ejaan atau gunakan form Registrasi Baru.
                </p>
                <a href={registrationUrl} className="action-pill action-pill--primary action-pill--lg full-width">
                  <UserPlus size={16} /> Buka Form Registrasi Baru
                </a>
              </div>
            )}

            {/* Lebih dari 1 kecocokan: konfirmasi tambahan singkat */}
            {hasSearched && matches.length > 1 && !selectedGuest && (
              <div className="portal-disambiguate-box">
                <h3>Konfirmasi Identitas Anda</h3>
                <p>
                  Ditemukan {matches.length} peserta dengan nama serupa. Pilih data yang sesuai dengan Almamater / Kab. Kota Anda:
                </p>
                <div className="portal-disambiguate-list">
                  {matches.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      className="portal-disambiguate-item"
                      onClick={() => setSelectedGuest(item)}
                    >
                      <strong>{item.name}</strong>
                      <span>
                        {[
                          item.almamater || 'Almamater -',
                          item.dufah ? `Duf'ah ${item.dufah}` : '',
                          item.kota || '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Kartu konfirmasi tamu ditemukan */}
            {selectedGuest && (
              <div className="portal-guest-card">
                <div className="portal-guest-status-row">
                  <span
                    className={`portal-status-pill ${
                      selectedGuest.status_checkin === 'Hadir' ? 'is-present' : 'is-pending'
                    }`}
                  >
                    {selectedGuest.status_checkin === 'Hadir' ? (
                      <>
                        <CheckCircle2 size={14} /> Sudah Check-in
                      </>
                    ) : (
                      <>
                        <Clock size={14} /> Belum Check-in
                      </>
                    )}
                  </span>
                </div>

                <h2 className="portal-guest-name">{selectedGuest.name}</h2>

                <div className="public-checkin-ticket">
                  {selectedGuest.almamater && (
                    <div className="public-checkin-ticket-row">
                      <span><Building2 size={14} /> Almamater / Instansi</span>
                      <strong>{selectedGuest.almamater}</strong>
                    </div>
                  )}
                  {selectedGuest.dufah && (
                    <div className="public-checkin-ticket-row">
                      <span><ShieldCheck size={14} /> Duf&apos;ah</span>
                      <strong>{selectedGuest.dufah}</strong>
                    </div>
                  )}
                  {selectedGuest.kota && (
                    <div className="public-checkin-ticket-row">
                      <span><MapPin size={14} /> Kab. / Kota</span>
                      <strong>{selectedGuest.kota}</strong>
                    </div>
                  )}
                  {selectedGuest.status_checkin === 'Hadir' && (
                    <>
                      <div className="public-checkin-ticket-row">
                        <span><Ticket size={14} /> Kode Registrasi</span>
                        <strong className="public-checkin-code">{selectedGuest.checkin_code}</strong>
                      </div>
                      {selectedGuest.checked_in_at && (
                        <div className="public-checkin-ticket-row">
                          <span><Clock size={14} /> Waktu Hadir</span>
                          <strong>
                            {new Date(selectedGuest.checked_in_at).toLocaleString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: false,
                            })}
                          </strong>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {checkinError && (
                  <div className="events-message events-error" style={{ marginTop: 12 }}>
                    {checkinError}
                  </div>
                )}

                {selectedGuest.status_checkin !== 'Hadir' ? (
                  <button
                    type="button"
                    className="btn-primary full public-checkin-submit"
                    style={{ marginTop: 16 }}
                    onClick={() => void handleConfirmCheckin()}
                    disabled={checkingIn}
                  >
                    <CheckCircle2 size={17} />
                    {checkingIn ? 'Menyimpan Kehadiran...' : 'Konfirmasi Check-in Sekarang'}
                  </button>
                ) : (
                  <p className="public-invite-note" style={{ marginTop: 14 }}>
                    Kehadiran Anda sudah tercatat. Tunjukkan kode registrasi di atas kepada panitia bila diperlukan.
                  </p>
                )}

                <button
                  type="button"
                  className="btn-secondary full"
                  style={{ marginTop: 10 }}
                  onClick={handleResetSearch}
                >
                  Cari Nama Lain
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  )
}
