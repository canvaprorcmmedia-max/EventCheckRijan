import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  QrCode,
  ShieldCheck,
  Ticket,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  createDefaultFormFields,
  normalizeFormSchema,
  type FormField,
} from '../types/form'

type PublicEventInfo = {
  id: string
  name: string
  description: string | null
  event_date: string | null
  location: string | null
  status: 'draft' | 'active' | 'archived'
  form_schema: unknown
  public_slug?: string | null
  portal_slug?: string | null
}

type CheckinSuccessResult = {
  id: string
  name: string
  invitation_code: string
  checked_in_at: string
  event_name: string
  event_date: string | null
  location: string | null
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function extractEventIdentifier(): string {
  const match = window.location.pathname.match(/^\/event\/([^/]+)\/checkin\/?$/i)
  if (!match) return ''
  try {
    return decodeURIComponent(match[1]).trim()
  } catch {
    return match[1].trim()
  }
}

export default function PublicEventCheckinPage() {
  const identifier = useMemo(() => extractEventIdentifier(), [])
  const [event, setEvent] = useState<PublicEventInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [values, setValues] = useState<Record<string, string | boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [result, setResult] = useState<CheckinSuccessResult | null>(null)

  useEffect(() => {
    let active = true
    async function fetchEvent() {
      if (!identifier) {
        setLoadError('URL check-in tidak valid.')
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
        .select('id, name, description, event_date, location, status, form_schema, public_slug, portal_slug')
        .or(filter)
        .limit(1)
        .maybeSingle()

      if (!active) return

      if (error) {
        setLoadError('Gagal memuat informasi acara. Silakan coba lagi.')
        setEvent(null)
      } else if (!data) {
        setLoadError('Acara tidak ditemukan atau pendaftaran QR belum dibuka.')
        setEvent(null)
      } else {
        setEvent(data as PublicEventInfo)
      }
      setLoading(false)
    }

    void fetchEvent()
    return () => {
      active = false
    }
  }, [identifier])

  const activeFields: FormField[] = useMemo(() => {
    if (!event) return []
    const parsed = normalizeFormSchema(event.form_schema)
    const source = parsed.length > 0 ? parsed : createDefaultFormFields()
    return source.filter(f => f.enabled !== false)
  }, [event])

  function setFieldValue(fieldId: string, val: string | boolean) {
    setValues(prev => ({ ...prev, [fieldId]: val }))
  }

  function resolveCoreFields(responses: Record<string, string | boolean>) {
    const nameField =
      activeFields.find(f => f.id === 'nama_lengkap') ||
      activeFields.find(f => f.label.toLowerCase().includes('nama')) ||
      activeFields.find(f => f.type === 'text')

    const instField =
      activeFields.find(f => f.id === 'instansi') ||
      activeFields.find(f => {
        const lower = f.label.toLowerCase()
        return lower.includes('instansi') || lower.includes('kelas') || lower.includes('asal') || lower.includes('lembaga')
      })

    const rawName = nameField ? responses[nameField.id] : ''
    const rawInst = instField ? responses[instField.id] : ''

    return {
      name: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : 'Tamu',
      institution: typeof rawInst === 'string' && rawInst.trim() ? rawInst.trim() : null,
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!event) return
    setSubmitError('')

    for (const field of activeFields) {
      const val = values[field.id]
      if (field.required) {
        if (field.type === 'checkbox') {
          if (val !== true) {
            setSubmitError(`"${field.label}" wajib dicentang.`)
            return
          }
        } else if (typeof val !== 'string' || !val.trim()) {
          setSubmitError(`"${field.label}" wajib diisi.`)
          return
        }
      }
      if (field.type === 'email' && typeof val === 'string' && val.trim()) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim())) {
          setSubmitError(`Format email pada "${field.label}" tidak valid.`)
          return
        }
      }
    }

    const cleanedResponses: Record<string, string | boolean> = {}
    for (const field of activeFields) {
      const val = values[field.id]
      if (field.type === 'checkbox') {
        cleanedResponses[field.id] = Boolean(val)
      } else if (typeof val === 'string' && val.trim()) {
        cleanedResponses[field.id] = val.trim()
      }
    }

    const core = resolveCoreFields(cleanedResponses)

    setSubmitting(true)
    const { data, error } = await supabase.rpc('public_self_checkin', {
      p_event_identifier: event.id,
      p_name: core.name,
      p_institution: core.institution,
      p_category: 'Reguler',
      p_custom_responses: cleanedResponses,
    })
    setSubmitting(false)

    if (error) {
      setSubmitError(error.message || 'Gagal menyimpan data check-in. Silakan coba lagi.')
      return
    }

    setResult(data as CheckinSuccessResult)
  }

  function handleResetForm() {
    setValues({})
    setSubmitError('')
    setResult(null)
  }

  const formattedEventDate = event?.event_date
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
            <p>Memuat formulir check-in acara...</p>
          </div>
        ) : loadError || !event ? (
          <div className="public-checkin-state public-checkin-error-box">
            <AlertCircle size={32} />
            <h2>Halaman Tidak Tersedia</h2>
            <p>{loadError || 'Acara tidak ditemukan.'}</p>
          </div>
        ) : result ? (
          <div className="public-checkin-success">
            <div className="public-checkin-success-icon">
              <CheckCircle2 size={36} />
            </div>
            <span className="public-invite-eyebrow">CHECK-IN BERHASIL</span>
            <h1>Selamat Datang, {result.name}!</h1>
            <p className="public-checkin-subtitle">
              Kehadiran Anda pada <strong>{result.event_name}</strong> telah tercatat.
            </p>

            <div className="public-checkin-ticket">
              <div className="public-checkin-ticket-row">
                <span><Ticket size={14} /> Kode Registrasi</span>
                <strong className="public-checkin-code">{result.invitation_code}</strong>
              </div>
              <div className="public-checkin-ticket-row">
                <span><Clock size={14} /> Waktu Check-in</span>
                <strong>
                  {new Date(result.checked_in_at).toLocaleString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </strong>
              </div>
              {result.location && (
                <div className="public-checkin-ticket-row">
                  <span><MapPin size={14} /> Lokasi</span>
                  <strong>{result.location}</strong>
                </div>
              )}
            </div>

            <p className="public-invite-note">
              Simpan atau tunjukkan layar ini kepada panitia jika diperlukan.
            </p>

            <button
              type="button"
              className="btn-secondary full"
              style={{ marginTop: 18 }}
              onClick={handleResetForm}
            >
              Check-in Tamu Lainnya
            </button>
          </div>
        ) : (
          <>
            <div className="public-checkin-event-head">
              <span className="public-invite-eyebrow">
                <QrCode size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                REGISTRASI &amp; CHECK-IN TAMU
              </span>
              <h1>{event.name}</h1>
              {event.description && <p className="public-checkin-desc">{event.description}</p>}

              {(formattedEventDate || event.location) && (
                <div className="public-invite-meta" style={{ marginTop: 12 }}>
                  {formattedEventDate && (
                    <span><CalendarDays size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{formattedEventDate}</span>
                  )}
                  {event.location && (
                    <span><MapPin size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{event.location}</span>
                  )}
                </div>
              )}
            </div>

            {submitError && (
              <div className="events-message events-error" style={{ textAlign: 'left', marginBottom: 14 }}>
                {submitError}
              </div>
            )}

            <form className="public-checkin-form" onSubmit={handleSubmit}>
              {activeFields.map(field => {
                const rawVal = values[field.id]
                const strVal = typeof rawVal === 'string' ? rawVal : ''

                return (
                  <div key={field.id} className="public-checkin-field">
                    <label className="form-label" htmlFor={`field_${field.id}`}>
                      {field.label}
                      {field.required && <span className="fb-req-star"> *</span>}
                    </label>

                    {field.type === 'textarea' ? (
                      <textarea
                        id={`field_${field.id}`}
                        className="form-input public-checkin-textarea"
                        rows={3}
                        placeholder={field.placeholder}
                        value={strVal}
                        onChange={e => setFieldValue(field.id, e.target.value)}
                        required={field.required}
                      />
                    ) : field.type === 'select' ? (
                      <select
                        id={`field_${field.id}`}
                        className="form-input"
                        value={strVal}
                        onChange={e => setFieldValue(field.id, e.target.value)}
                        required={field.required}
                      >
                        <option value="">{field.placeholder || `-- Pilih ${field.label} --`}</option>
                        {(field.options || []).map((opt, idx) => (
                          <option key={idx} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : field.type === 'radio' ? (
                      <div className="public-checkin-choices">
                        {(field.options || []).map((opt, idx) => (
                          <label key={idx} className="public-checkin-choice">
                            <input
                              type="radio"
                              name={`field_${field.id}`}
                              value={opt}
                              checked={strVal === opt}
                              onChange={() => setFieldValue(field.id, opt)}
                              required={field.required && idx === 0 && !strVal}
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    ) : field.type === 'checkbox' ? (
                      <label className="public-checkin-choice">
                        <input
                          id={`field_${field.id}`}
                          type="checkbox"
                          checked={rawVal === true}
                          onChange={e => setFieldValue(field.id, e.target.checked)}
                        />
                        <span>{field.placeholder || field.label}</span>
                      </label>
                    ) : (
                      <input
                        id={`field_${field.id}`}
                        className="form-input"
                        type={field.type === 'phone' ? 'tel' : field.type}
                        placeholder={field.placeholder}
                        value={strVal}
                        onChange={e => setFieldValue(field.id, e.target.value)}
                        required={field.required}
                      />
                    )}

                    {field.helperText && (
                      <small className="fb-helper">{field.helperText}</small>
                    )}
                  </div>
                )
              })}

              <button
                type="submit"
                className="btn-primary full public-checkin-submit"
                disabled={submitting}
              >
                <ShieldCheck size={17} />
                {submitting ? 'Memproses Check-in...' : 'Submit & Check-in Sekarang'}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  )
}
