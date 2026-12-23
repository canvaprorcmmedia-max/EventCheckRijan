import { useState } from 'react'
import { ArrowDown, ArrowUp, RotateCcw, Save, SlidersHorizontal, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { TableColumnPreference } from '../types/form'

export type DynamicColumnDef = {
  key: string
  label: string
  isCustom?: boolean
}

export default function ColumnSettingsModal({
  eventId,
  allColumns,
  initialPreferences,
  onClose,
  onSaved,
}: {
  eventId: string
  allColumns: DynamicColumnDef[]
  initialPreferences: TableColumnPreference[]
  onClose: () => void
  onSaved: (prefs: TableColumnPreference[]) => void
}) {
  const [items, setItems] = useState<Array<DynamicColumnDef & { visible: boolean }>>(() => {
    const prefMap = new Map(initialPreferences.map(p => [p.key, p]))
    const ordered = [...allColumns].sort((a, b) => {
      const pa = prefMap.get(a.key)
      const pb = prefMap.get(b.key)
      if (pa && pb) return pa.order - pb.order
      if (pa) return -1
      if (pb) return 1
      return 0
    })
    return ordered.map(col => ({
      ...col,
      visible: prefMap.get(col.key)?.visible ?? true,
    }))
  })

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function toggleVisible(key: string) {
    setItems(prev =>
      prev.map(item => (item.key === key ? { ...item, visible: !item.visible } : item))
    )
  }

  function moveItem(index: number, dir: -1 | 1) {
    const target = index + dir
    if (target < 0 || target >= items.length) return
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    setItems(next)
  }

  function handleReset() {
    setItems(allColumns.map(col => ({ ...col, visible: true })))
  }

  async function handleSave() {
    const visibleCount = items.filter(i => i.visible).length
    if (visibleCount === 0) {
      setError('Minimal harus ada 1 kolom yang ditampilkan.')
      return
    }

    setError('')
    setSaving(true)

    const prefs: TableColumnPreference[] = items.map((item, idx) => ({
      key: item.key,
      visible: item.visible,
      order: idx,
    }))

    try {
      window.localStorage.setItem(
        `eventcheckrijan:table-config:${eventId}`,
        JSON.stringify({ columns: prefs })
      )
    } catch {
      // Abaikan jika localStorage tidak tersedia
    }

    const { error: updateError } = await supabase
      .from('events')
      .update({ table_config: { columns: prefs } })
      .eq('id', eventId)

    setSaving(false)

    if (updateError) {
      setError(`Gagal menyimpan ke Supabase: ${updateError.message}`)
      return
    }

    onSaved(prefs)
    onClose()
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="col-settings-title">
      <div className="modal" style={{ width: 'min(100%, 500px)' }}>
        <div className="modal-head">
          <div>
            <h2 id="col-settings-title">
              <SlidersHorizontal size={16} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              Atur Kolom Tabel
            </h2>
            <p>Pilih kolom yang tampil dan atur urutannya untuk event ini.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup">
            <X size={18} />
          </button>
        </div>

        {error && <div className="events-message events-error" style={{ marginBottom: 12 }}>{error}</div>}

        <div className="col-settings-list">
          {items.map((item, index) => (
            <div key={item.key} className="col-settings-row">
              <label className="col-settings-check">
                <input
                  type="checkbox"
                  checked={item.visible}
                  onChange={() => toggleVisible(item.key)}
                />
                <span>{item.label}</span>
                {item.isCustom && <small className="col-settings-badge">Form</small>}
              </label>

              <div className="col-settings-move">
                <button
                  type="button"
                  className="fb-icon-btn"
                  disabled={index === 0}
                  onClick={() => moveItem(index, -1)}
                  aria-label={`Naikkan ${item.label}`}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  className="fb-icon-btn"
                  disabled={index === items.length - 1}
                  onClick={() => moveItem(index, 1)}
                  aria-label={`Turunkan ${item.label}`}
                >
                  <ArrowDown size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="action-pill action-pill--soft" onClick={handleReset} disabled={saving}>
            <RotateCcw size={13} /> Reset Default
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button type="button" className="btn-primary" onClick={() => void handleSave()} disabled={saving}>
              <Save size={14} /> {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
