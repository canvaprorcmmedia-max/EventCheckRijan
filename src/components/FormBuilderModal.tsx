import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  createDefaultFormFields,
  FIELD_TYPE_LABELS,
  normalizeFormSchema,
  type FormField,
  type FormFieldType,
} from '../types/form'

export type FormBuilderEvent = {
  id: string
  name: string
  event_date?: string | null
  location?: string | null
  form_schema?: unknown
}

function makeFieldId(label: string, existingIds: Set<string>): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'field'
  let candidate = base
  let counter = 2
  while (existingIds.has(candidate)) {
    candidate = `${base}_${counter}`
    counter += 1
  }
  return candidate
}

export default function FormBuilderModal({
  event,
  onClose,
  onSaved,
}: {
  event: FormBuilderEvent
  onClose: () => void
  onSaved: (schema: FormField[]) => void | Promise<void>
}) {
  const [fields, setFields] = useState<FormField[]>(() => {
    const existing = normalizeFormSchema(event.form_schema)
    return existing.length > 0 ? existing : createDefaultFormFields()
  })
  const [expandedId, setExpandedId] = useState<string | null>(() => {
    const existing = normalizeFormSchema(event.form_schema)
    return existing[0]?.id ?? 'nama_lengkap'
  })
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  function reindex(list: FormField[]): FormField[] {
    return list.map((f, idx) => ({ ...f, order: idx }))
  }

  function handleAddField() {
    const existingIds = new Set(fields.map(f => f.id))
    const newId = makeFieldId(`pertanyaan_${fields.length + 1}`, existingIds)
    const newField: FormField = {
      id: newId,
      label: `Pertanyaan ${fields.length + 1}`,
      type: 'text',
      placeholder: 'Masukkan jawaban...',
      required: false,
      options: [],
      helperText: '',
      order: fields.length,
      enabled: true,
    }
    setFields(prev => reindex([...prev, newField]))
    setExpandedId(newId)
  }

  function handleDuplicate(index: number) {
    const source = fields[index]
    const existingIds = new Set(fields.map(f => f.id))
    const newId = makeFieldId(`${source.id}_copy`, existingIds)
    const copy: FormField = {
      ...source,
      id: newId,
      label: `${source.label} (Salinan)`,
      options: source.options ? [...source.options] : [],
      isDefault: false,
    }
    const next = [...fields]
    next.splice(index + 1, 0, copy)
    setFields(reindex(next))
    setExpandedId(newId)
  }

  function handleDelete(index: number) {
    const target = fields[index]
    if (fields.length <= 1) {
      setError('Minimal harus ada 1 field pada form.')
      return
    }
    setError('')
    const next = fields.filter((_, i) => i !== index)
    setFields(reindex(next))
    if (expandedId === target.id) {
      setExpandedId(next[0]?.id ?? null)
    }
  }

  function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= fields.length) return
    const next = [...fields]
    const [moved] = next.splice(index, 1)
    next.splice(targetIndex, 0, moved)
    setFields(reindex(next))
  }

  function handleDrop(targetIndex: number) {
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null)
      return
    }
    const next = [...fields]
    const [moved] = next.splice(dragIndex, 1)
    next.splice(targetIndex, 0, moved)
    setFields(reindex(next))
    setDragIndex(null)
  }

  function updateField(index: number, patch: Partial<FormField>) {
    setFields(prev =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    )
  }

  function handleAddOption(fieldIndex: number) {
    const field = fields[fieldIndex]
    const currentOpts = field.options || []
    updateField(fieldIndex, {
      options: [...currentOpts, `Opsi ${currentOpts.length + 1}`],
    })
  }

  function handleUpdateOption(fieldIndex: number, optIndex: number, value: string) {
    const field = fields[fieldIndex]
    const nextOpts = [...(field.options || [])]
    nextOpts[optIndex] = value
    updateField(fieldIndex, { options: nextOpts })
  }

  function handleRemoveOption(fieldIndex: number, optIndex: number) {
    const field = fields[fieldIndex]
    const nextOpts = (field.options || []).filter((_, i) => i !== optIndex)
    updateField(fieldIndex, { options: nextOpts })
  }

  function handleResetDefault() {
    setError('')
    const defaults = createDefaultFormFields()
    setFields(defaults)
    setExpandedId(defaults[0]?.id ?? null)
  }

  async function handleSave() {
    setError('')
    setSuccess('')

    const activeFields = fields.filter(f => f.enabled !== false)
    if (activeFields.length === 0) {
      setError('Aktifkan minimal 1 field untuk form tamu.')
      return
    }

    for (const f of fields) {
      if (!f.label.trim()) {
        setError('Semua field wajib memiliki Label.')
        return
      }
      if ((f.type === 'select' || f.type === 'radio') && f.enabled !== false) {
        const cleanOpts = (f.options || []).map(o => o.trim()).filter(Boolean)
        if (cleanOpts.length === 0) {
          setError(`Field "${f.label}" bertipe ${FIELD_TYPE_LABELS[f.type]} wajib memiliki minimal 1 opsi.`)
          return
        }
      }
    }

    const sanitized = reindex(fields).map(f => ({
      ...f,
      label: f.label.trim(),
      placeholder: f.placeholder?.trim() || '',
      helperText: f.helperText?.trim() || '',
      options: (f.options || []).map(o => o.trim()).filter(Boolean),
    }))

    setSaving(true)
    const { error: updateError } = await supabase
      .from('events')
      .update({ form_schema: sanitized })
      .eq('id', event.id)

    setSaving(false)

    if (updateError) {
      setError(`Gagal menyimpan draf form: ${updateError.message}`)
      return
    }

    setSuccess('Draf form berhasil disimpan ke Supabase.')
    await onSaved(sanitized)
  }

  const enabledFields = fields.filter(f => f.enabled !== false)

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="form-builder-title">
      <div className="modal form-builder-modal">
        <div className="modal-head">
          <div>
            <h2 id="form-builder-title">Atur Form (Draf Isian) — {event.name}</h2>
            <p>Sesuaikan field yang akan diisi tamu saat scan QR Check-in Mandiri.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup">
            <X size={18} />
          </button>
        </div>

        {error && <div className="events-message events-error" style={{ marginBottom: 12 }}>{error}</div>}
        {success && <div className="events-message events-success" style={{ marginBottom: 12 }}>{success}</div>}

        <div className="form-builder-layout">
          {/* Kolom Kiri: Daftar & Editor Field */}
          <div className="form-builder-editor">
            <div className="form-builder-toolbar">
              <button type="button" className="action-pill action-pill--primary" onClick={handleAddField}>
                <Plus size={14} /> Tambah Field
              </button>
              <button type="button" className="action-pill action-pill--soft" onClick={handleResetDefault}>
                <RotateCcw size={14} /> Reset Default
              </button>
            </div>

            <div className="form-builder-list">
              {fields.map((field, index) => {
                const isExpanded = expandedId === field.id
                const isEnabled = field.enabled !== false
                const needsOptions = field.type === 'select' || field.type === 'radio'

                return (
                  <div
                    key={field.id}
                    className={`fb-field-card ${!isEnabled ? 'is-disabled' : ''} ${dragIndex === index ? 'is-dragging' : ''}`}
                    draggable
                    onDragStart={() => setDragIndex(index)}
                    onDragOver={e => e.preventDefault()}
                    onDrop={() => handleDrop(index)}
                    onDragEnd={() => setDragIndex(null)}
                  >
                    <div className="fb-field-header" onClick={() => setExpandedId(isExpanded ? null : field.id)}>
                      <span className="fb-drag-handle" title="Geser untuk ubah urutan">
                        <GripVertical size={15} />
                      </span>
                      <div className="fb-field-title">
                        <strong>
                          {field.label || '(Tanpa Label)'}
                          {field.required && <span className="fb-req-star"> *</span>}
                        </strong>
                        <small>
                          {FIELD_TYPE_LABELS[field.type]}
                          {!isEnabled ? ' · Nonaktif' : ''}
                        </small>
                      </div>

                      <div className="fb-field-actions" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          className="fb-icon-btn"
                          title="Naikkan urutan"
                          disabled={index === 0}
                          onClick={() => handleMove(index, -1)}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="fb-icon-btn"
                          title="Turunkan urutan"
                          disabled={index === fields.length - 1}
                          onClick={() => handleMove(index, 1)}
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="fb-icon-btn"
                          title="Duplikat field"
                          onClick={() => handleDuplicate(index)}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          type="button"
                          className="fb-icon-btn fb-icon-btn--danger"
                          title="Hapus field"
                          onClick={() => handleDelete(index)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="fb-field-body">
                        <div className="fb-grid-2">
                          <div>
                            <label className="form-label">Label Field *</label>
                            <input
                              className="form-input"
                              value={field.label}
                              onChange={e => updateField(index, { label: e.target.value })}
                              placeholder="Contoh: Nama Lengkap"
                            />
                          </div>
                          <div>
                            <label className="form-label">Tipe Input</label>
                            <select
                              className="form-input"
                              value={field.type}
                              onChange={e => {
                                const nextType = e.target.value as FormFieldType
                                const patch: Partial<FormField> = { type: nextType }
                                if ((nextType === 'select' || nextType === 'radio') && (!field.options || field.options.length === 0)) {
                                  patch.options = ['Opsi 1', 'Opsi 2']
                                }
                                updateField(index, patch)
                              }}
                            >
                              {Object.entries(FIELD_TYPE_LABELS).map(([val, text]) => (
                                <option key={val} value={val}>{text}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="fb-grid-2">
                          <div>
                            <label className="form-label">Placeholder</label>
                            <input
                              className="form-input"
                              value={field.placeholder || ''}
                              onChange={e => updateField(index, { placeholder: e.target.value })}
                              placeholder="Teks petunjuk di dalam input"
                            />
                          </div>
                          <div>
                            <label className="form-label">Teks Bantuan (Opsional)</label>
                            <input
                              className="form-input"
                              value={field.helperText || ''}
                              onChange={e => updateField(index, { helperText: e.target.value })}
                              placeholder="Keterangan singkat di bawah field"
                            />
                          </div>
                        </div>

                        {needsOptions && (
                          <div className="fb-options-box">
                            <div className="fb-options-head">
                              <label className="form-label" style={{ margin: 0 }}>Pilihan Opsi</label>
                              <button
                                type="button"
                                className="action-pill action-pill--info"
                                onClick={() => handleAddOption(index)}
                              >
                                <Plus size={12} /> Tambah Opsi
                              </button>
                            </div>
                            <div className="fb-options-list">
                              {(field.options || []).map((opt, optIdx) => (
                                <div key={optIdx} className="fb-option-row">
                                  <input
                                    className="form-input"
                                    value={opt}
                                    onChange={e => handleUpdateOption(index, optIdx, e.target.value)}
                                    placeholder={`Opsi ${optIdx + 1}`}
                                  />
                                  <button
                                    type="button"
                                    className="fb-icon-btn fb-icon-btn--danger"
                                    onClick={() => handleRemoveOption(index, optIdx)}
                                    aria-label="Hapus opsi"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="fb-toggles">
                          <label className="fb-switch-label">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={e => updateField(index, { required: e.target.checked })}
                            />
                            <span>Wajib diisi (Required)</span>
                          </label>

                          <label className="fb-switch-label">
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              onChange={e => updateField(index, { enabled: e.target.checked })}
                            />
                            <span>Tampilkan di form</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Kolom Kanan: Live Preview HP */}
          <div className="form-builder-preview">
            <div className="fb-preview-title">
              <Smartphone size={15} /> Live Preview Tampilan HP
            </div>

            <div className="fb-phone-frame">
              <div className="fb-phone-notch" />
              <div className="fb-phone-screen">
                <div className="fb-phone-banner">
                  <span>CHECK-IN MANDIRI</span>
                  <h4>{event.name}</h4>
                  {event.location && <small>{event.location}</small>}
                </div>

                <div className="fb-phone-fields">
                  {enabledFields.map(field => (
                    <div key={field.id} className="fb-preview-field">
                      <label>
                        {field.label}
                        {field.required && <span className="fb-req-star"> *</span>}
                      </label>

                      {field.type === 'textarea' ? (
                        <textarea className="form-input" rows={2} placeholder={field.placeholder} readOnly />
                      ) : field.type === 'select' ? (
                        <select className="form-input" disabled>
                          <option>{field.placeholder || '-- Pilih --'}</option>
                          {(field.options || []).map((opt, idx) => (
                            <option key={idx}>{opt}</option>
                          ))}
                        </select>
                      ) : field.type === 'radio' ? (
                        <div className="fb-preview-choices">
                          {(field.options || []).map((opt, idx) => (
                            <label key={idx} className="fb-preview-choice">
                              <input type="radio" name={`preview_${field.id}`} disabled />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ) : field.type === 'checkbox' ? (
                        <label className="fb-preview-choice">
                          <input type="checkbox" disabled />
                          <span>{field.placeholder || field.label}</span>
                        </label>
                      ) : (
                        <input
                          className="form-input"
                          type={field.type === 'phone' ? 'tel' : field.type}
                          placeholder={field.placeholder}
                          readOnly
                        />
                      )}

                      {field.helperText && <small className="fb-helper">{field.helperText}</small>}
                    </div>
                  ))}
                </div>

                <button type="button" className="btn-primary full" disabled style={{ opacity: 0.9, marginTop: 12 }}>
                  Submit &amp; Check-in
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Tutup
          </button>
          <button type="button" className="btn-primary" onClick={() => void handleSave()} disabled={saving}>
            <Save size={15} /> {saving ? 'Menyimpan...' : 'Simpan ke Supabase'}
          </button>
        </div>
      </div>
    </div>
  )
}
