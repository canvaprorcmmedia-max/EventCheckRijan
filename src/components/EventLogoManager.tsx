import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import '../event-logos.css'

type Logo = {
  id: string
  display_name: string
  object_path: string
  sort_order: number
  show_on_invitation: boolean
  show_on_qr: boolean
  show_on_report: boolean
  created_at: string
}

type Flag = 'show_on_invitation' | 'show_on_qr' | 'show_on_report'
type Props = { eventId: string; eventName: string; onChanged?: () => void | Promise<void> }

const bucket = supabase.storage.from('eventcheck-branding')
const maxSize = 2 * 1024 * 1024
const flags: { key: Flag; label: string }[] = [
  { key: 'show_on_invitation', label: 'Undangan' },
  { key: 'show_on_qr', label: 'QR' },
  { key: 'show_on_report', label: 'Laporan' }
]

async function validateImage(file: File): Promise<{ extension: string; mime: string }> {
  if (!file.size || file.size > maxSize) throw new Error('Ukuran gambar harus lebih dari 0 dan maksimal 2 MiB.')
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const png = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)
  const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  const format = png ? { extension: 'png', mime: 'image/png' } : jpeg ? { extension: 'jpg', mime: 'image/jpeg' } : webp ? { extension: 'webp', mime: 'image/webp' } : null
  if (!format || file.type !== format.mime) throw new Error('Pilih file PNG, JPEG, atau WebP yang valid dan sesuai jenisnya.')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'))
      image.src = url
    })
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 4096 || image.naturalHeight > 4096) {
      throw new Error('Dimensi gambar maksimal 4096 × 4096 piksel.')
    }
  } finally {
    URL.revokeObjectURL(url)
  }
  return format
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Terjadi kesalahan. Silakan coba lagi.'
}

export default function EventLogoManager({ eventId, eventName, onChanged }: Props) {
  const [logos, setLogos] = useState<Logo[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [preview, setPreview] = useState('')
  const [validating, setValidating] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const selection = useRef(0)
  const activeEvent = useRef(eventId)
  activeEvent.current = eventId

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const { data, error: loadError } = await supabase.from('event_branding_assets')
      .select('id, display_name, object_path, sort_order, show_on_invitation, show_on_qr, show_on_report, created_at')
      .eq('event_id', eventId).order('sort_order').order('created_at').order('id')
    if (activeEvent.current !== eventId) return
    if (loadError) {
      setError(`Gagal memuat logo: ${loadError.message}`)
      setLogos([])
    } else setLogos((data || []) as Logo[])
    setLoading(false)
  }, [eventId])

  useEffect(() => {
    setLogos([])
    setFile(null)
    setName('')
    setNotice('')
    selection.current++
    setValidating(false)
    if (fileInput.current) fileInput.current.value = ''
    void load()
  }, [load])

  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function changed() {
    await load()
    try { await onChanged?.() } catch { setNotice('Perubahan tersimpan, tetapi tampilan terkait gagal diperbarui.') }
  }

  async function chooseFile(selected: File | undefined) {
    const current = ++selection.current
    setFile(null)
    setError('')
    if (!selected) { setValidating(false); return }
    setValidating(true)
    try {
      await validateImage(selected)
      if (current !== selection.current) return
      setFile(selected)
      setName(previous => previous || selected.name.replace(/\.[^.]+$/, ''))
    } catch (err) {
      if (current !== selection.current) return
      setError(message(err))
      if (fileInput.current) fileInput.current.value = ''
    } finally {
      if (current === selection.current) setValidating(false)
    }
  }

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!file || !name.trim() || saving || loading || validating) return
    setSaving(true); setError(''); setNotice('')
    try {
      const format = await validateImage(file)
      const path = `events/${eventId}/${crypto.randomUUID()}.${format.extension}`
      const { error: uploadError } = await bucket.upload(path, file, { contentType: format.mime, upsert: false })
      if (uploadError) throw new Error(`Gagal mengunggah logo: ${uploadError.message}`)
      const { error: insertError } = await supabase.from('event_branding_assets').insert({
        event_id: eventId, display_name: name.trim(), object_path: path, mime_type: format.mime,
        sort_order: logos.reduce((max, logo) => Math.max(max, logo.sort_order), -1) + 1
      })
      if (insertError) {
        const { error: cleanupError } = await bucket.remove([path])
        throw new Error(`Gagal menyimpan data logo: ${insertError.message}.${cleanupError ? ` File yang baru diunggah gagal dibersihkan: ${cleanupError.message}` : ''}`)
      }
      if (activeEvent.current === eventId) {
        setFile(null); setName('')
        if (fileInput.current) fileInput.current.value = ''
        setNotice('Logo berhasil ditambahkan.')
        await changed()
      }
    } catch (err) { if (activeEvent.current === eventId) setError(message(err)) }
    finally { setSaving(false) }
  }

  async function toggle(logo: Logo, flag: Flag) {
    setSaving(true); setError(''); setNotice('')
    try {
      const { data, error: updateError } = await supabase.from('event_branding_assets')
        .update({ [flag]: !logo[flag] }).eq('id', logo.id).eq('event_id', eventId).select('id')
      if (updateError || !data?.length) throw new Error(updateError?.message || 'Logo tidak ditemukan atau tidak dapat diubah.')
      await changed()
    } catch (err) { setError(`Gagal mengubah pilihan: ${message(err)}`) }
    finally { setSaving(false) }
  }

  async function move(index: number, direction: -1 | 1) {
    const other = index + direction
    if (other < 0 || other >= logos.length) return
    setSaving(true); setError(''); setNotice('')
    try {
      const reordered = [...logos]
      ;[reordered[index], reordered[other]] = [reordered[other], reordered[index]]
      for (let i = 0; i < reordered.length; i++) {
        if (reordered[i].sort_order === i) continue
        const { data, error: updateError } = await supabase.from('event_branding_assets')
          .update({ sort_order: i }).eq('id', reordered[i].id).eq('event_id', eventId).select('id')
        if (updateError || !data?.length) throw new Error(updateError?.message || 'Logo tidak ditemukan atau tidak dapat diubah.')
      }
      await changed()
    } catch (err) {
      await changed()
      setError(`Urutan mungkin hanya tersimpan sebagian: ${message(err)}. Periksa kembali urutannya.`)
    } finally { setSaving(false) }
  }

  async function remove(logo: Logo) {
    if (!window.confirm(`Hapus logo “${logo.display_name}” dari acara ini?`)) return
    setSaving(true); setError(''); setNotice('')
    try {
      const { data, error: deleteError } = await supabase.from('event_branding_assets')
        .delete().eq('id', logo.id).eq('event_id', eventId).select('id')
      if (deleteError || !data?.length) throw new Error(deleteError?.message || 'Logo tidak ditemukan atau tidak dapat dihapus.')
      let cleanupMessage = ''
      if (logo.object_path.startsWith(`events/${eventId}/`)) {
        const { error: storageError } = await bucket.remove([logo.object_path])
        if (storageError) cleanupMessage = `Data logo dihapus, tetapi file gagal dibersihkan: ${storageError.message}`
      }
      await changed()
      if (cleanupMessage) setError(cleanupMessage)
      else setNotice('Logo berhasil dihapus.')
    } catch (err) { setError(`Gagal menghapus logo: ${message(err)}`) }
    finally { setSaving(false) }
  }

  const busy = saving || loading || validating
  return (
    <section className="event-logos" aria-label={`Logo acara ${eventName}`}>
      <div className="event-logos__heading"><h3>Logo tambahan acara</h3><p>Kelola logo untuk {eventName}. Logo organisasi tidak berubah.</p></div>
      {error && <p className="event-logos__error" role="alert">{error}</p>}
      {notice && <p className="event-logos__notice" role="status">{notice}</p>}
      <form className="event-logos__form" onSubmit={upload}>
        <label>File logo <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" disabled={saving || loading} onChange={e => void chooseFile(e.target.files?.[0])} /></label>
        <small>PNG, JPEG, atau WebP; maksimal 2 MiB dan 4096 × 4096 piksel.</small>
        {validating && <span role="status">Memeriksa gambar...</span>}
        {preview && <img className="event-logos__preview" src={preview} alt="Pratinjau logo baru" />}
        <label>Nama logo <input type="text" value={name} maxLength={200} disabled={saving || loading} onChange={e => setName(e.target.value)} required /></label>
        <button type="submit" disabled={busy || !file || !name.trim()}>{saving ? 'Menyimpan...' : 'Tambah logo'}</button>
      </form>
      {loading ? <p role="status">Memuat logo...</p> : logos.length === 0 ? <p>Belum ada logo tambahan.</p> : (
        <ol className="event-logos__list">
          {logos.map((logo, index) => (
            <li className="event-logos__item" key={logo.id}>
              <img className="event-logos__thumbnail" src={bucket.getPublicUrl(logo.object_path).data.publicUrl} alt={`Logo ${logo.display_name}`} />
              <div className="event-logos__details"><strong>{logo.display_name}</strong><span>Urutan {index + 1}</span>
                <div className="event-logos__flags">{flags.map(flag => <label key={flag.key}><input type="checkbox" checked={logo[flag.key]} disabled={busy} onChange={() => void toggle(logo, flag.key)} /> {flag.label}</label>)}</div>
              </div>
              <div className="event-logos__actions">
                <button type="button" disabled={busy || index === 0} onClick={() => void move(index, -1)} aria-label={`Naikkan ${logo.display_name}`}>↑ Naik</button>
                <button type="button" disabled={busy || index === logos.length - 1} onClick={() => void move(index, 1)} aria-label={`Turunkan ${logo.display_name}`}>↓ Turun</button>
                <button type="button" disabled={busy} onClick={() => void remove(logo)}>Hapus</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {saving && <p role="status">Menyimpan perubahan...</p>}
    </section>
  )
}
