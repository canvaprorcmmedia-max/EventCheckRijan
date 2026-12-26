import { useEffect, useMemo, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { supabase } from './lib/supabase'
import {
  getGuestsByEvent,
  deleteGuestsFromEvent,
  addGuestToEvent,
  checkInGuest
} from './lib/guestService'
import EventsPage from './components/EventsPage'
import StaffPage from './components/StaffPage'
import GuestImportModal from './components/GuestImportModal'
import { QRCodeSVG } from 'qrcode.react'
import {
  Users, UserCheck, UserRoundX, Crown, ArrowUpRight, Download, Plus,
  Search, Filter, CheckCircle2, ScanLine,
  Upload, CalendarDays, MapPin, ChevronRight, X,
  QrCode, UserPlus, Check, Info, ChartNoAxesCombined,
  Camera, AlertCircle, RotateCcw, SlidersHorizontal
} from 'lucide-react'
import Sidebar, { type Page } from './components/Sidebar'
import Topbar, { type AdminAccountInfo } from './components/Topbar'
import StatCard from './components/StatCard'
import ColumnSettingsModal, { type DynamicColumnDef } from './components/ColumnSettingsModal'
import type { Guest, GuestCategory } from './types'
import {
  formatResponseValue,
  normalizeFormSchema,
  normalizeTableConfig,
  type FormField,
  type TableColumnPreference,
} from './types/form'
import ExcelJS from 'exceljs'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

type ActiveEvent = {
  id: string
  name: string
  description: string | null
  event_date: string | null
  location: string | null
  status: 'draft' | 'active' | 'archived'
  portal_slug?: string | null
  public_slug?: string | null
  form_schema?: unknown
  table_config?: unknown
}
type BrandingAsset = {
  id: string
  display_name: string
  object_path: string
  show_on_qr: boolean
  show_on_report: boolean
  url: string
}

type CategoryColorToken = {
  main: string
  soft: string
  border: string
  text: string
}

const CATEGORY_PALETTE: CategoryColorToken[] = [
  { main: '#168456', soft: '#ecfdf5', border: '#a7f3d0', text: '#065f46' }, // Emerald
  { main: '#2563eb', soft: '#eff6ff', border: '#bfdbfe', text: '#1e40af' }, // Sapphire Blue
  { main: '#7c3aed', soft: '#f5f3ff', border: '#ddd6fe', text: '#5b21b6' }, // Royal Violet
  { main: '#d97706', soft: '#fffbeb', border: '#fde68a', text: '#92400e' }, // Warm Amber
  { main: '#e11d48', soft: '#fff1f2', border: '#fecdd3', text: '#9f1239' }, // Rose Pink
  { main: '#0d9488', soft: '#f0fdfa', border: '#99f6e4', text: '#115e59' }, // Ocean Teal
  { main: '#4f46e5', soft: '#eef2ff', border: '#c7d2fe', text: '#3730a3' }, // Deep Indigo
  { main: '#ea580c', soft: '#fff7ed', border: '#fed7aa', text: '#9a3412' }, // Sunset Orange
]

function getCategoryColor(category: string, orderedCategories?: string[]): CategoryColorToken {
  const key = category.trim()
  if (orderedCategories && orderedCategories.length > 0) {
    const idx = orderedCategories.indexOf(key)
    if (idx >= 0) return CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]
  }
  let hash = 0
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0
  }
  return CATEGORY_PALETTE[Math.abs(hash) % CATEGORY_PALETTE.length]
}

async function loadBrandingImage(url: string): Promise<{ data: string; width: number; height: number } | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('Gambar tidak dapat dibaca'))
        image.src = objectUrl
      })
      if (!image.naturalWidth || !image.naturalHeight) return null
      const scale = Math.min(1, 600 / image.naturalWidth, 600 / image.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      return { data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  } catch {
    return null
  }
}

const PAGE_STORAGE_KEY = 'eventcheckrijan:last-page'

const VALID_PAGES: Page[] = [
  'dashboard',
  'checkin',
  'guests',
  'reports',
  'events',
  'staff',
  'settings'
]
function App() {
  const [page, setPage] = useState<Page>(() => {
    try {
      const savedPage = window.localStorage.getItem(PAGE_STORAGE_KEY)

      return VALID_PAGES.includes(savedPage as Page)
        ? (savedPage as Page)
        : 'dashboard'
    } catch {
      return 'dashboard'
    }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activeEvents, setActiveEvents] = useState<ActiveEvent[]>([])
  const [activeEvent, setActiveEvent] = useState<ActiveEvent | null>(null)
  const [eventLoading, setEventLoading] = useState(true)
  const [branding, setBranding] = useState<{ eventId: string; assets: BrandingAsset[] } | null>(null)
  const [brandingRefresh, setBrandingRefresh] = useState(0)
  const brandingAssets = useMemo(() => {
    if (!activeEvent?.id || branding?.eventId !== activeEvent.id) return []
    return branding.assets
  }, [branding, activeEvent?.id])

  useEffect(() => {
    let cancelled = false
    const eventId = activeEvent?.id
    setBranding(null)
    if (eventId) {
      void (async () => {
        try {
          const { data, error } = await supabase.from('event_branding_assets')
            .select('id, display_name, object_path, show_on_qr, show_on_report')
            .eq('event_id', eventId)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
          if (error) throw error
          if (!cancelled) setBranding({
            eventId,
            assets: (data || []).map(item => ({
              ...item,
              url: supabase.storage.from('eventcheck-branding').getPublicUrl(item.object_path).data.publicUrl
            }))
          })
        } catch {
          if (!cancelled) setBranding({ eventId, assets: [] })
        }
      })()
    }
    return () => { cancelled = true }
  }, [activeEvent?.id, brandingRefresh])
useEffect(() => {
  try {
    window.localStorage.setItem(PAGE_STORAGE_KEY, page)
  } catch (error) {
    console.warn('Gagal menyimpan halaman terakhir:', error)
  }
}, [page])
  useEffect(() => {
    let cancelled = false
    async function loadActiveEvents() {
      const { data, error } = await supabase
        .from('events')
        .select('id, name, description, event_date, location, status, portal_slug, public_slug, form_schema, table_config')
        .eq('status', 'active')
        .order('event_date', { ascending: false })

      if (cancelled) return
      if (error) {
        console.error('Gagal mengambil event aktif:', error.message)
        setActiveEvents([])
        setActiveEvent(null)
      } else {
        const available = (data || []) as ActiveEvent[]
        setActiveEvents(available)
        const savedId = window.localStorage.getItem('eventcheckrijan:selected-event-id')
        const selected = available.find(event => event.id === savedId) || available[0] || null
        setActiveEvent(selected)
        if (selected) window.localStorage.setItem('eventcheckrijan:selected-event-id', selected.id)
        else window.localStorage.removeItem('eventcheckrijan:selected-event-id')
      }
      setEventLoading(false)
    }
    void loadActiveEvents()
    return () => { cancelled = true }
  }, [])

  function selectActiveEvent(eventId: string) {
    const selected = activeEvents.find(event => event.id === eventId) || null
    setActiveEvent(selected)
    if (selected) window.localStorage.setItem('eventcheckrijan:selected-event-id', selected.id)
  }


const [guests, setGuests] = useState<Guest[]>([])
const [guestsLoading, setGuestsLoading] = useState(false)
const [guestsError, setGuestsError] = useState('')

useEffect(() => {
  let cancelled = false

  async function loadGuests() {
    if (!activeEvent?.id) {
      setGuests([])
      setGuestsLoading(false)
      setGuestsError('')
      return
    }

    setGuestsLoading(true)
    setGuestsError('')

    try {
      const data = await getGuestsByEvent(activeEvent.id)

      if (!cancelled) {
        setGuests(data)
      }
    } catch (error) {
      if (!cancelled) {
        console.error('Gagal memuat data tamu:', error)
        setGuestsError(
          error instanceof Error
            ? error.message
            : 'Gagal memuat data tamu.'
        )
        setGuests([])
      }
    } finally {
      if (!cancelled) {
        setGuestsLoading(false)
      }
    }
  }

  void loadGuests()

  return () => {
    cancelled = true
  }
}, [activeEvent?.id])

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'Hadir' | 'Belum hadir'>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [adminProfile, setAdminProfile] = useState<AdminAccountInfo | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [newName, setNewName] = useState('')
  const [newCategory, setNewCategory] = useState<GuestCategory>('Reguler')
  const [notice, setNotice] = useState('')
  const [inviteGuest, setInviteGuest] = useState<Guest | null>(null)

  useEffect(() => {
    let active = true
    async function loadAdminAccount() {
      const { data: userData } = await supabase.auth.getUser()
      const user = userData.user
      if (!active || !user) return
      const { data: profileData } = await supabase
        .from('profiles')
        .select('full_name, role, is_active')
        .eq('id', user.id)
        .single()
      if (!active) return
      setAdminProfile({
        id: user.id,
        fullName: profileData?.full_name || user.email?.split('@')[0] || 'Admin Rijan',
        email: user.email || '-',
        role: profileData?.role || 'admin',
        isActive: profileData?.is_active !== false,
        avatarUrl: typeof user.user_metadata?.avatar_url === 'string' ? user.user_metadata.avatar_url : null
      })
    }
    void loadAdminAccount()
    return () => { active = false }
  }, [])

  async function handleUploadAdminAvatar(file: File) {
    if (!adminProfile?.id) throw new Error('Sesi akun tidak ditemukan.')
    const allowedMimes: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp'
    }
    const ext = allowedMimes[file.type]
    if (!ext) throw new Error('Gunakan file gambar PNG, JPEG, atau WebP.')
    if (!file.size || file.size > 2 * 1024 * 1024) {
      throw new Error('Ukuran foto maksimal 2 MiB.')
    }

    const storagePath = `avatars/${adminProfile.id}/profile.${ext}`
    const { error: uploadError } = await supabase.storage
      .from('eventcheck-branding')
      .upload(storagePath, file, { contentType: file.type, upsert: true })
    if (uploadError) throw new Error(`Gagal mengunggah foto: ${uploadError.message}`)

    const publicUrl = `${supabase.storage.from('eventcheck-branding').getPublicUrl(storagePath).data.publicUrl}?t=${Date.now()}`
    const { error: authError } = await supabase.auth.updateUser({
      data: { avatar_url: publicUrl }
    })
    if (authError) throw new Error(`Foto terunggah, tetapi gagal disimpan ke profil: ${authError.message}`)

    setAdminProfile(prev => prev ? { ...prev, avatarUrl: publicUrl } : prev)
    setNotice('Foto profil admin berhasil diperbarui.')
  }

  async function handleRemoveAdminAvatar() {
    if (!adminProfile?.id) return
    const { error: authError } = await supabase.auth.updateUser({
      data: { avatar_url: null }
    })
    if (authError) throw new Error(`Gagal menghapus foto profil: ${authError.message}`)
    setAdminProfile(prev => prev ? { ...prev, avatarUrl: null } : prev)
    setNotice('Foto profil dihapus.')
  }

  // Reset filter saat berpindah event aktif agar daftar tamu tidak tampak kosong.
  useEffect(() => {
    setStatusFilter('all')
    setCategoryFilter('all')
  }, [activeEvent?.id])

  // Simpan data demo di browser agar link undangan tetap bisa diuji setelah refresh.
  
  // Halaman undangan publik: dapat dibuka tanpa masuk ke dashboard admin.
  const inviteTokenFromUrl = window.location.pathname.startsWith('/undangan/')
    ? window.location.pathname.split('/')[2]
    : null
  const publicInviteGuest = inviteTokenFromUrl
    ? guests.find(g => g.inviteToken === inviteTokenFromUrl)
    : null

  const present = guests.filter(g => g.status === 'Hadir').length
  const recent = useMemo(() => {
    return guests
      .filter(g => g.status === 'Hadir')
      .slice()
      .sort((a, b) => {
        const timeA = a.checkedInAt ? new Date(a.checkedInAt).getTime() : 0
        const timeB = b.checkedInAt ? new Date(b.checkedInAt).getTime() : 0
        return timeB - timeA
      })
      .slice(0, 6)
  }, [guests])

  const allCategories = useMemo(
    () => Array.from(new Set(guests.map(g => g.category.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'id')),
    [guests]
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return guests.filter(g => {
      if (statusFilter !== 'all' && g.status !== statusFilter) return false
      if (categoryFilter !== 'all' && g.category.trim() !== categoryFilter) return false
      if (!query) return true
      const customText = g.customResponses
        ? Object.values(g.customResponses).map(v => formatResponseValue(v)).join(' ')
        : ''
      return `${g.name} ${g.invitationCode} ${g.institution} ${g.category} ${customText}`.toLowerCase().includes(query)
    })
  }, [guests, search, statusFilter, categoryFilter])

  async function checkIn(id: string) {
  const target = guests.find(g => g.id === id)

  if (!target) return

  if (target.status === 'Hadir') {
    setNotice(`${target.name} sudah tercatat hadir.`)
    return
  }

  if (!activeEvent?.id) {
    setNotice('Tidak ada acara aktif.')
    return
  }

  try {
    const checkedInAt = await checkInGuest(
      activeEvent.id,
      id
    )

    setGuests(current =>
      current.map(g =>
        g.id === id
          ? {
              ...g,
              status: 'Hadir',
              checkedInAt
            }
          : g
      )
    )

    setNotice(
      `${target.name} berhasil check-in.`
    )

    window.setTimeout(() => setNotice(''), 3500)

  } catch (error) {
    console.error('Gagal check-in:', error)

    setNotice(
      error instanceof Error
        ? error.message
        : 'Gagal menyimpan check-in.'
    )
  }
}
  
async function addGuest() {
  if (!activeEvent?.id) {
    setNotice('Belum ada acara aktif. Aktifkan acara terlebih dahulu.')
    return
  }

  if (!newName.trim() || !newCategory.trim()) {
    setNotice('Nama tamu dan kategori wajib diisi.')
    return
  }

  try {
    const newGuest = await addGuestToEvent(activeEvent.id, {
      name: newName.trim(),
      institution: 'Tamu undangan',
      category: newCategory.trim(),
      guestGroup: ''
    })

    setGuests(current => [newGuest, ...current])
    setNewName('')
    setNewCategory('Reguler')
    setShowAdd(false)
    setPage('guests')
    setInviteGuest(newGuest)

    setNotice('Tamu berhasil disimpan ke database Supabase.')
    window.setTimeout(() => setNotice(''), 3500)
  } catch (error) {
    console.error('Gagal menambahkan tamu:', error)

    setNotice(
      error instanceof Error
        ? error.message
        : 'Gagal menyimpan data tamu.'
    )
  }
}


async function handleDeleteGuests(guestIds: string[]) {
  if (!activeEvent?.id) {
    setNotice('Tidak ada acara aktif. Data tamu tidak dapat dihapus.')
    return
  }

  if (guestIds.length === 0) {
    setNotice('Pilih data tamu yang ingin dihapus.')
    return
  }

  const confirmed = window.confirm(
    `Yakin ingin menghapus ${guestIds.length} data tamu yang dipilih? Tindakan ini tidak dapat dibatalkan.`
  )

  if (!confirmed) return

  try {
    await deleteGuestsFromEvent(activeEvent.id, guestIds)

    const updatedGuests = await getGuestsByEvent(activeEvent.id)
    setGuests(updatedGuests)

    setNotice(`${guestIds.length} data tamu berhasil dihapus.`)
    window.setTimeout(() => setNotice(''), 3500)
  } catch (error) {
    console.error('Gagal menghapus tamu:', error)
    setNotice(
      error instanceof Error
        ? error.message
        : 'Gagal menghapus data tamu.'
    )
  }
}

async function downloadInviteQR() {
  const svg = document.getElementById(
    'invite-qr-svg'
  ) as SVGSVGElement | null

  if (!svg || !inviteGuest) {
    setNotice('QR Code tidak ditemukan.')
    return
  }

  try {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 680

    const ctx = canvas.getContext('2d')

    if (!ctx) {
      throw new Error('Canvas tidak dapat dibuat.')
    }

    // Background kartu
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 1200, 680)

    // Bingkai kartu
    ctx.strokeStyle = '#171717'
    ctx.lineWidth = 8
    ctx.strokeRect(8, 8, 1184, 664)

    // Ornamen geometris sisi kanan
    ctx.save()
    ctx.strokeStyle = '#171717'
    ctx.lineWidth = 20

    const circles = [
      [1130, 80, 120],
      [1180, 300, 170],
      [1100, 590, 130],
      [950, 30, 100],
      [1000, 680, 160]
    ]

    circles.forEach(([x, y, radius]) => {
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.stroke()
    })

    ctx.restore()

    // Area putih untuk QR
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(735, 105, 410, 460)

    // Identitas aplikasi
    ctx.fillStyle = '#171717'
    ctx.font = 'bold 34px Arial'
    ctx.fillText('EVENTCHECK', 75, 85)

    ctx.font = 'bold 19px Arial'
    ctx.fillText('RIJAN', 75, 112)

    ctx.fillRect(75, 135, 530, 4)

    // Logo event
    const qrLogos = brandingAssets.filter(asset => asset.show_on_qr).slice(0, 4)
    const logoImages = await Promise.all(qrLogos.map(asset => loadBrandingImage(asset.url)))
    await Promise.all(logoImages.map((logo, index) => new Promise<void>(resolve => {
      if (!logo) return resolve()
      const image = new Image()
      image.onload = () => {
        const scale = Math.min(100 / image.naturalWidth, 40 / image.naturalHeight)
        ctx.drawImage(image, 260 + index * 110, 75 - image.naturalHeight * scale / 2, image.naturalWidth * scale, image.naturalHeight * scale)
        resolve()
      }
      image.onerror = () => resolve()
      image.src = logo.data
    })))

    // Label undangan
    const textTopY = 190
    ctx.font = 'bold 20px Arial'
    ctx.fillText('UNDANGAN RESMI', 75, textTopY)

    // Nama acara
    const eventName = activeEvent?.name || 'Acara EventCheckRijan'

    ctx.font = '24px Arial'
    ctx.fillStyle = '#555555'
    ctx.fillText(eventName.substring(0, 48), 75, textTopY + 40)

    // Nama tamu
    ctx.fillStyle = '#111111'

    let nameSize = 52
    while (nameSize > 28) {
      ctx.font = `bold ${nameSize}px Arial`

      if (ctx.measureText(inviteGuest.name).width <= 590) {
        break
      }

      nameSize -= 2
    }

    ctx.fillText(inviteGuest.name, 75, textTopY + 135)

    // Informasi tamu
    ctx.font = '23px Arial'
    ctx.fillStyle = '#555555'

    ctx.fillText(
      inviteGuest.institution || '-',
      75,
      textTopY + 185
    )

    ctx.font = 'bold 19px Arial'
    ctx.fillStyle = '#171717'

    ctx.fillText(
      `KATEGORI: ${inviteGuest.category}`,
      75,
      textTopY + 235
    )

    ctx.font = '19px Arial'
    ctx.fillText(
      `KELOMPOK: ${inviteGuest.guestGroup || '-'}`,
      75,
      textTopY + 275
    )

    // Kode undangan
    ctx.fillRect(75, 505, 530, 2)

    ctx.font = 'bold 24px Arial'
    ctx.fillText(
      `KODE: ${inviteGuest.invitationCode}`,
      75,
      550
    )

    // Tanggal acara
    const eventDate = activeEvent?.event_date
      ? new Date(
          activeEvent.event_date +
          (activeEvent.event_date.length === 10
            ? 'T00:00:00'
            : '')
        ).toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'long',
          year: 'numeric'
        })
      : ''

    ctx.font = '17px Arial'
    ctx.fillStyle = '#666666'
    ctx.fillText(eventDate, 75, 595)

    // Buat QR dari SVG asli
    const clonedSvg = svg.cloneNode(true) as SVGSVGElement
    clonedSvg.setAttribute('width', '500')
    clonedSvg.setAttribute('height', '500')

    const svgData = new XMLSerializer().serializeToString(clonedSvg)

    const svgBlob = new Blob([svgData], {
      type: 'image/svg+xml;charset=utf-8'
    })

    const svgUrl = URL.createObjectURL(svgBlob)
    const qrImage = new Image()

    qrImage.onload = () => {
      try {
        // Panel QR
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(755, 125, 370, 370)

        // QR besar
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(qrImage, 770, 140, 340, 340)

        // Label scan
        ctx.fillStyle = '#171717'
        ctx.textAlign = 'center'
        ctx.font = 'bold 22px Arial'
        ctx.fillText('SCAN UNTUK CHECK-IN', 940, 535)

        ctx.font = '16px Arial'
        ctx.fillStyle = '#555555'
        ctx.fillText('Tunjukkan kartu ini kepada petugas', 940, 565)

        ctx.textAlign = 'left'

        canvas.toBlob(blob => {
          URL.revokeObjectURL(svgUrl)

          if (!blob) {
            setNotice('Gagal membuat kartu undangan.')
            return
          }

          const downloadUrl = URL.createObjectURL(blob)
          const link = document.createElement('a')

          link.href = downloadUrl
          link.download = `Kartu-${inviteGuest.invitationCode}.png`
          link.click()

          URL.revokeObjectURL(downloadUrl)

          setNotice('Kartu undangan berhasil diunduh.')
          setTimeout(() => setNotice(''), 3500)
        }, 'image/png')
      } catch (error) {
        URL.revokeObjectURL(svgUrl)
        console.error(error)
        setNotice('Gagal membuat kartu undangan.')
      }
    }

    qrImage.onerror = () => {
      URL.revokeObjectURL(svgUrl)
      setNotice('Gagal memproses QR Code.')
    }

    qrImage.src = svgUrl

  } catch (error) {
    console.error('Gagal mengunduh kartu:', error)
    setNotice('Gagal membuat kartu undangan.')
  }
}

const pageContent = () => {
  if (guestsLoading) {
    return <div className="empty-state">Memuat data tamu...</div>
  }

  if (guestsError) {
    return <div className="empty-state">{guestsError}</div>
  }

  if (page === 'dashboard') return (
    <Dashboard
      guests={guests}
      present={present}
      recent={recent}
      onNavigate={setPage}
      onOpenCategoryInGuests={(category) => {
        setSearch('')
        setStatusFilter('all')
        setCategoryFilter(category)
        setPage('guests')
      }}
      onCheckin={checkIn}
      onInvite={setInviteGuest}
      activeEvent={activeEvent}
      brandingAssets={brandingAssets}
      eventLoading={eventLoading}
    />
  )

  if (page === 'checkin') {
    return (
      <Checkin
        guests={guests}
        search={search}
        setSearch={setSearch}
        onCheckin={checkIn}
        onAdd={() => setShowAdd(true)}
      />
    )
  }

  if (page === 'guests') {
    return (
      <GuestsPage
        guests={filtered}
        totalGuestsCount={guests.length}
        categories={allCategories}
        search={search}
        setSearch={setSearch}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        categoryFilter={categoryFilter}
        setCategoryFilter={setCategoryFilter}
        onCheckin={checkIn}
        onDelete={handleDeleteGuests}
        onAdd={() => setShowAdd(true)}
        onInvite={setInviteGuest}
        onImport={() => setShowImport(true)}
        onExport={() => setPage('reports')}
        showImport={showImport}
        eventId={activeEvent?.id || ''}
        activeEvent={activeEvent}
        onTableConfigSaved={(prefs) => {
          if (!activeEvent) return
          const nextConfig = { columns: prefs }
          setActiveEvent({ ...activeEvent, table_config: nextConfig })
          setActiveEvents(prev => prev.map(ev => ev.id === activeEvent.id ? { ...ev, table_config: nextConfig } : ev))
        }}
        onCloseImport={() => setShowImport(false)}
        onImported={async () => {
          if (!activeEvent?.id) return
          const updatedGuests = await getGuestsByEvent(activeEvent.id)
          setGuests(updatedGuests)
        }}
      />
    )
  }

  if (page === 'reports') {
  return (
    <Reports
      guests={guests}
      present={present}
      activeEvent={activeEvent}
      brandingAssets={brandingAssets}
    />
  )
}

  if (page === 'events') return <EventsPage onEventsChanged={async () => {
    setBrandingRefresh(value => value + 1)
    const { data } = await supabase.from('events').select('id, name, description, event_date, location, status, portal_slug, public_slug, form_schema, table_config').eq('status', 'active').order('event_date', { ascending: false })
    const available = (data || []) as ActiveEvent[]
    setActiveEvents(available)
    const stillSelected = available.find(event => event.id === activeEvent?.id) || available[0] || null
    setActiveEvent(stillSelected)
    if (stillSelected) window.localStorage.setItem('eventcheckrijan:selected-event-id', stillSelected.id)
    else window.localStorage.removeItem('eventcheckrijan:selected-event-id')
  }} />

  if (page === 'staff') return <StaffPage />

  return <SettingsPage />
}

  // Tampilkan halaman undangan publik ketika URL berisi token undangan.
  if (inviteTokenFromUrl) {
    if (eventLoading || guestsLoading) {
      return <main className="public-invite-page"><p>Memuat undangan...</p></main>
    }

    if (publicInviteGuest) {
      return <PublicInvitation guest={publicInviteGuest} eventName={activeEvent?.name || 'EventCheckRijan'} />
    }

    return (
      <main className="public-invite-page">
        <section className="public-invite-card">
          <h1>Undangan tidak ditemukan</h1>
          <p>Link undangan tidak valid atau acara tidak tersedia.</p>
        </section>
      </main>
    )
  }

  return <div className="app-shell">
    <Sidebar
  activePage={page}
  activeEvents={activeEvents}
  selectedEventId={activeEvent?.id || ''}
  primaryLogoUrl={brandingAssets[0]?.url}
  primaryLogoAlt={brandingAssets[0]?.display_name}
  onSelectEvent={selectActiveEvent}
  onNavigate={setPage}
  mobileOpen={mobileOpen}
  onClose={() => setMobileOpen(false)}
  onLogout={() => {
  try {
    window.localStorage.removeItem(PAGE_STORAGE_KEY)
  } catch (error) {
    console.warn('Gagal menghapus halaman tersimpan:', error)
  }

  void supabase.auth.signOut()
}}
/>
    <main className="main-area">
      <Topbar
        page={page}
        onMenuClick={() => setMobileOpen(true)}
        guests={guests}
        recent={recent}
        activeEventName={activeEvent?.name}
        adminProfile={adminProfile}
        onNavigate={setPage}
        onQuickSearchGuests={(query) => {
          setStatusFilter('all')
          setCategoryFilter('all')
          setSearch(query)
          setPage('guests')
        }}
        onCheckin={checkIn}
        onInvite={setInviteGuest}
        onUploadAvatar={handleUploadAdminAvatar}
        onRemoveAvatar={handleRemoveAdminAvatar}
        onLogout={() => {
          try {
            window.localStorage.removeItem(PAGE_STORAGE_KEY)
          } catch (error) {
            console.warn('Gagal menghapus halaman tersimpan:', error)
          }
          void supabase.auth.signOut()
        }}
      />
      <div className="content-area">{pageContent()}</div>
      <footer className="footer"><span>© 2026 EventCheckRijan</span><span>Event Guest Management System <b>•</b> Versi 0.1.0</span></footer>
    </main>
    {notice && <div className="toast"><CheckCircle2 size={18}/>{notice}<button onClick={() => setNotice('')}><X size={16}/></button></div>}
    
    {showAdd && <div className="modal-backdrop" onClick={() => setShowAdd(false)}><div className="modal" onClick={e => e.stopPropagation()}>
      <div className="modal-head"><div><h2>Daftarkan tamu undangan</h2><p>Tamu akan menerima link undangan dan QR pribadi.</p></div><button className="icon-button" onClick={() => setShowAdd(false)}><X size={19}/></button></div>
      <label className="form-label">Nama lengkap</label><input className="form-input" autoFocus value={newName} onChange={e => setNewName(e.target.value)} placeholder="Masukkan nama tamu"/>
      <label className="form-label">Kategori tamu</label>
      <input
        className="form-input"
        value={newCategory}
        onChange={e => setNewCategory(e.target.value)}
        placeholder="Ketik kategori, contoh: WISUDAWAN, DOSEN, PANITIA"
        maxLength={80}
        required
      />
      <small style={{ display: 'block', marginTop: 6, color: '#64748b' }}>
        Isi kategori sesuai kebutuhan acara. Nama kategori tidak dibatasi pilihan bawaan.
      </small>
      
<div className="modal-actions">
  <button
    className="btn-secondary"
    onClick={() => setShowAdd(false)}
  >
    Batal
  </button>

  <button
    className="btn-primary"
    onClick={addGuest}
    disabled={!newName.trim()}
  >
    <UserPlus size={16} /> Simpan & Buat Undangan
  </button>
</div>

      


    </div></div>}
    
{inviteGuest && (
  <div
    className="modal-backdrop"
    onClick={() => setInviteGuest(null)}
  >
    <div
      className="modal invitation-modal"
      onClick={e => e.stopPropagation()}
    >
      <div className="modal-head">
        <div>
          <h2>Undangan tamu</h2>
          <p>Bagikan link ini kepada {inviteGuest.name}.</p>
        </div>
        <button
          className="icon-button"
          onClick={() => setInviteGuest(null)}
        >
          <X size={19} />
        </button>
      </div>

      <div className="invite-qr">
        <QRCodeSVG
          id="invite-qr-svg"
          value={`${window.location.origin}/undangan/${inviteGuest.inviteToken}`}
          size={190}
          level="H"
          includeMargin
        />
      </div>

      <div className="invite-code">
        {inviteGuest.invitationCode}
      </div>

      <label className="form-label">
        Link undangan pribadi
      </label>

      <input
        className="form-input"
        readOnly
        value={`${window.location.origin}/undangan/${inviteGuest.inviteToken}`}
        onFocus={e => e.currentTarget.select()}
      />

      
      <div className="modal-actions">
        <button
          className="btn-secondary"
          onClick={() => {
            navigator.clipboard?.writeText(
              `${window.location.origin}/undangan/${inviteGuest.inviteToken}`
            )
            setNotice('Link undangan disalin.')
          }}
        >
          Salin link
        </button>

        <button
          className="btn-secondary"
          onClick={downloadInviteQR}
        >
          <Download size={16} /> Download QR
        </button>

        <button
          className="btn-primary"
          onClick={() => setInviteGuest(null)}
        >
          Selesai
        </button>
      </div>

    </div>
  </div>
)}

</div>
  }
  
function Dashboard({
  guests,
  present,
  recent,
  onNavigate,
  onOpenCategoryInGuests,
  onCheckin,
  onInvite,
  activeEvent,
  brandingAssets,
  eventLoading
}: {
  guests: Guest[]
  present: number
  recent: Guest[]
  onNavigate: (p: Page) => void
  onOpenCategoryInGuests: (category: string) => void
  onCheckin: (id: string) => void
  onInvite: (guest: Guest) => void
  activeEvent: ActiveEvent | null
  brandingAssets: BrandingAsset[]
  eventLoading: boolean
}) {
  const total = guests.length
  const percent = total ? Math.round(present / total * 100) : 0
  const primaryLogo = brandingAssets[0]
  const extraLogos = brandingAssets.slice(1, 5)
  const [primaryLogoError, setPrimaryLogoError] = useState(false)
  const [statsCategory, setStatsCategory] = useState<string>('all')
  const [selectedCategoryModal, setSelectedCategoryModal] = useState<string | null>(null)
  const [categoryModalStatus, setCategoryModalStatus] = useState<'all' | 'Hadir' | 'Belum hadir'>('all')

  const categories = useMemo(
    () => Array.from(new Set(guests.map(g => g.category.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'id')),
    [guests]
  )

  useEffect(() => {
    setPrimaryLogoError(false)
  }, [primaryLogo?.url])

  useEffect(() => {
    if (statsCategory !== 'all' && !categories.includes(statsCategory)) {
      setStatsCategory('all')
    }
  }, [categories, statsCategory])

  const showPrimaryLogo = Boolean(primaryLogo?.url && !primaryLogoError)

  const statsGuests = useMemo(() => {
    if (statsCategory === 'all') return guests
    return guests.filter(g => g.category.trim() === statsCategory)
  }, [guests, statsCategory])

  const statsTotal = statsGuests.length
  const statsPresent = statsGuests.filter(g => g.status === 'Hadir').length
  const statsAbsent = statsTotal - statsPresent
  const statsPresentPercent = statsTotal ? Math.round((statsPresent / statsTotal) * 100) : 0
  const statsAbsentPercent = statsTotal ? 100 - statsPresentPercent : 0

  const activeCategoryColor: CategoryColorToken = statsCategory === 'all'
    ? { main: '#168456', soft: '#ecfdf5', border: '#a7f3d0', text: '#065f46' }
    : getCategoryColor(statsCategory, categories)

  // Segmen multi-warna untuk diagram lingkaran saat "Semua Kategori" aktif
  const donutRadius = 54
  const donutCircumference = 2 * Math.PI * donutRadius
  const donutSegments = useMemo(() => {
    if (statsCategory !== 'all') {
      const len = statsTotal ? (statsPresent / statsTotal) * donutCircumference : 0
      return [{
        key: statsCategory,
        label: statsCategory,
        color: activeCategoryColor.main,
        length: len,
        offset: 0
      }]
    }
    if (!total) return []
    let cumulative = 0
    return categories.map(cat => {
      const catPresent = guests.filter(g => g.category.trim() === cat && g.status === 'Hadir').length
      const length = (catPresent / total) * donutCircumference
      const segment = {
        key: cat,
        label: cat,
        color: getCategoryColor(cat, categories).main,
        length,
        offset: cumulative
      }
      cumulative += length
      return segment
    }).filter(seg => seg.length > 0)
  }, [statsCategory, statsTotal, statsPresent, donutCircumference, activeCategoryColor.main, total, categories, guests])

  const hourSlots = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
  const hourlyCounts = useMemo(() => {
    const counts = new Array(hourSlots.length).fill(0) as number[]
    for (const guest of statsGuests) {
      if (guest.status !== 'Hadir' || !guest.checkedInAt) continue
      const parsed = new Date(guest.checkedInAt)
      if (Number.isNaN(parsed.getTime())) continue
      const hour = parsed.getHours()
      const idx = hour < 7 ? 0 : hour > 18 ? hourSlots.length - 1 : hour - 7
      counts[idx] += 1
    }
    return counts
  }, [statsGuests])
  const maxHourCount = Math.max(...hourlyCounts, 1)

  const modalCategoryGuests = useMemo(() => {
    if (!selectedCategoryModal) return []
    return guests.filter(g => {
      if (g.category.trim() !== selectedCategoryModal) return false
      if (categoryModalStatus !== 'all' && g.status !== categoryModalStatus) return false
      return true
    })
  }, [guests, selectedCategoryModal, categoryModalStatus])

  const modalCategoryTotal = useMemo(() => {
    if (!selectedCategoryModal) return 0
    return guests.filter(g => g.category.trim() === selectedCategoryModal).length
  }, [guests, selectedCategoryModal])

  const modalCategoryPresent = useMemo(() => {
    if (!selectedCategoryModal) return 0
    return guests.filter(g => g.category.trim() === selectedCategoryModal && g.status === 'Hadir').length
  }, [guests, selectedCategoryModal])

  return <>
    <div className="event-banner">
  <div className={`event-banner-icon ${showPrimaryLogo ? 'event-banner-icon--logo' : ''}`}>
    {showPrimaryLogo ? (
      <img
        src={primaryLogo.url}
        alt={primaryLogo.display_name || `Logo ${activeEvent?.name || 'event'}`}
        className="event-logo-icon-img"
        onError={() => setPrimaryLogoError(true)}
      />
    ) : (
      <CalendarDays size={22} />
    )}
  </div>

  <div className="event-banner-copy">
    <span>
      {eventLoading
        ? 'MEMUAT EVENT'
        : activeEvent
          ? 'EVENT SEDANG BERLANGSUNG'
          : 'BELUM ADA EVENT AKTIF'}
    </span>

    <h2>
      {eventLoading
        ? 'Memuat informasi...'
        : activeEvent?.name || 'Belum ada event aktif'}
    </h2>

    <p>
      {activeEvent?.event_date && (
        <>
          <CalendarDays size={14} />
          {new Date(`${activeEvent.event_date}T00:00:00`).toLocaleDateString(
            'id-ID',
            { day: 'numeric', month: 'long', year: 'numeric' }
          )}
        </>
      )}

      {activeEvent?.event_date && activeEvent?.location && <i />}

      {activeEvent?.location && (
        <>
          <MapPin size={14} />
          {activeEvent.location}
        </>
      )}

      {!eventLoading && !activeEvent && 'Silakan aktifkan event melalui Manajemen Event.'}
    </p>
  </div>

  {extraLogos.length > 0 && <div className="dashboard-event-logos">
    {extraLogos.map(asset => <img key={asset.id} src={asset.url} alt={asset.display_name} onError={event => { event.currentTarget.style.display = 'none' }} style={{ width: 54, height: 46, objectFit: 'contain', background: 'white', borderRadius: 6, padding: 4 }} />)}
  </div>}
  <button
    className="banner-button"
    onClick={() => onNavigate('events')}
  >
    Detail event <ChevronRight size={16} />
  </button>
</div>
    <div className="section-title-row"><div><h2>Ringkasan kehadiran</h2><p>Berikut kondisi kehadiran tamu pada event aktif.</p></div><span className="live-indicator"><i/> Data langsung</span></div>
    <div className="stats-grid">
      <StatCard label="Total Tamu" value={String(total)} note="Seluruh data tamu" icon={Users} tone="blue"/>
      <StatCard label="Sudah Hadir" value={String(present)} note={`${percent}% dari total tamu`} icon={UserCheck} tone="green"/>
      <StatCard label="Belum Hadir" value={String(total - present)} note={`${total ? 100 - percent : 0}% menunggu check-in`} icon={UserRoundX} tone="amber"/>
      <StatCard label="Jumlah Kategori" value={String(categories.length)} note="Kategori dari data tamu" icon={Crown} tone="violet"/>
    </div>
    <section className="panel dashboard-category-panel">
      <div className="panel-heading"><div><h3>Ringkasan per kategori</h3><p>Klik salah satu kategori untuk melihat daftar tamu dan status kehadirannya.</p></div></div>
      {guests.length ? <div className="category-summary-grid">
        {categories.map(category => {
          const categoryGuests = guests.filter(g => g.category.trim() === category)
          const categoryPresent = categoryGuests.filter(g => g.status === 'Hadir').length
          const categoryAbsent = categoryGuests.length - categoryPresent
          const categoryPercent = categoryGuests.length ? Math.round(categoryPresent / categoryGuests.length * 100) : 0
          const color = getCategoryColor(category, categories)
          return <button
            type="button"
            className="category-summary-card category-summary-card--interactive"
            style={{ ['--cat-accent' as string]: color.main, ['--cat-soft' as string]: color.soft, ['--cat-border' as string]: color.border }}
            key={category}
            onClick={() => {
              setCategoryModalStatus('all')
              setSelectedCategoryModal(category)
            }}
          >
            <div className="category-summary-heading">
              <CategoryBadge category={category} orderedCategories={categories}/>
              <span className="category-percent-pill" style={{ background: color.soft, color: color.text, borderColor: color.border }}>
                {categoryPercent}% hadir
              </span>
            </div>
            <div className="category-summary-total">{categoryGuests.length}<small> total tamu</small></div>
            <div className="category-summary-stats">
              <span><i className="category-dot" style={{ background: color.main }}/>Hadir <strong>{categoryPresent}</strong></span>
              <span><i className="category-dot absent-dot"/>Belum hadir <strong>{categoryAbsent}</strong></span>
            </div>
            <div className="category-summary-progress"><i style={{ width: `${categoryPercent}%`, background: color.main }}/></div>
            <div className="category-card-cta" style={{ color: color.text }}>Lihat daftar tamu <ChevronRight size={14} /></div>
          </button>
        })}
      </div> : <div className="empty-state">Belum ada data tamu untuk ditampilkan.</div>}
    </section>
    <div className="dashboard-grid">
      <section className="panel attendance-panel">
        <div className="panel-heading panel-heading--wrap">
          <div>
            <h3>Statistik kehadiran</h3>
            <p>{statsCategory === 'all' ? 'Distribusi check-in seluruh kategori' : `Distribusi check-in kategori ${statsCategory}`}</p>
          </div>
          <label className="stats-category-picker">
            <span className="sr-only">Pilih kategori statistik</span>
            <select
              className="stats-category-select"
              value={statsCategory}
              onChange={event => setStatsCategory(event.target.value)}
            >
              <option value="all">Semua Kategori ({guests.length})</option>
              {categories.map(category => (
                <option key={category} value={category}>
                  {category} ({guests.filter(g => g.category.trim() === category).length})
                </option>
              ))}
            </select>
          </label>
        </div>

        {categories.length > 0 && (
          <div className="stats-category-chips" role="tablist" aria-label="Pilih kategori statistik">
            <button
              type="button"
              role="tab"
              aria-selected={statsCategory === 'all'}
              className={`cat-chip ${statsCategory === 'all' ? 'is-selected' : ''}`}
              style={{ ['--chip-color' as string]: '#168456', ['--chip-soft' as string]: '#ecfdf5', ['--chip-border' as string]: '#a7f3d0' }}
              onClick={() => setStatsCategory('all')}
            >
              <i className="cat-chip-dot" style={{ background: '#168456' }} />
              Semua
            </button>
            {categories.map(category => {
              const c = getCategoryColor(category, categories)
              const selected = statsCategory === category
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  key={category}
                  className={`cat-chip ${selected ? 'is-selected' : ''}`}
                  style={{ ['--chip-color' as string]: c.main, ['--chip-soft' as string]: c.soft, ['--chip-border' as string]: c.border }}
                  onClick={() => setStatsCategory(category)}
                >
                  <i className="cat-chip-dot" style={{ background: c.main }} />
                  {category}
                </button>
              )
            })}
          </div>
        )}

        <div className="chart-summary">
          <strong>{statsPresent} <small>dari {statsTotal} tamu hadir</small></strong>
          <div className="chart-summary-badges">
            <span
              className="chart-percent"
              style={{ background: activeCategoryColor.soft, color: activeCategoryColor.text, borderColor: activeCategoryColor.border }}
            >
              <ArrowUpRight size={15}/>{statsPresentPercent}% hadir
            </span>
            <span className="chart-absent-pill">{statsAbsentPercent}% belum hadir</span>
          </div>
        </div>
        <div className="bar-chart" key={statsCategory}>
          {hourlyCounts.map((count, i) => {
            const height = count > 0 ? Math.max(16, Math.round((count / maxHourCount) * 100)) : 6
            return (
              <div className="bar-column" key={hourSlots[i]} title={`Pukul ${String(hourSlots[i]).padStart(2, '0')}:00 — ${count} check-in`}>
                {count > 0 && <b className="bar-count-label" style={{ color: activeCategoryColor.text }}>{count}</b>}
                <div
                  className={`bar bar-animated ${count > 0 ? 'bar-current' : 'bar-empty'}`}
                  style={{
                    height: `${height}%`,
                    background: count > 0 ? `linear-gradient(180deg, ${activeCategoryColor.main}, ${activeCategoryColor.main}cc)` : undefined,
                    animationDelay: `${i * 35}ms`
                  }}
                />
                <span>{String(hourSlots[i]).padStart(2, '0')}</span>
              </div>
            )
          })}
        </div>
        <div className="chart-legend">
          <span><i style={{ background: activeCategoryColor.main }}/> Jumlah check-in per jam ({statsCategory === 'all' ? 'Semua Kategori' : statsCategory})</span>
          <span>Data langsung dari database</span>
        </div>
      </section>
      <section className="panel progress-panel">
        <div className="panel-heading">
          <div>
            <h3>Progres kehadiran</h3>
            <p>{statsCategory === 'all' ? 'Mengikuti seluruh kategori' : `Mengikuti kategori: ${statsCategory}`}</p>
          </div>
          <span
            className="stats-active-badge"
            style={{ background: activeCategoryColor.soft, color: activeCategoryColor.text, borderColor: activeCategoryColor.border }}
          >
            <i className="cat-chip-dot" style={{ background: activeCategoryColor.main }} />
            {statsCategory === 'all' ? 'Semua' : statsCategory}
          </span>
        </div>
        <div className="donut-wrap">
          <div className="svg-donut-container">
            <svg className="svg-donut" viewBox="0 0 140 140" role="img" aria-label={`Progres kehadiran ${statsPresentPercent}%`}>
              <circle
                className="svg-donut-track"
                cx="70"
                cy="70"
                r={donutRadius}
                fill="none"
                strokeWidth="16"
              />
              {donutSegments.map(seg => (
                <circle
                  key={seg.key}
                  className="svg-donut-segment"
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="16"
                  strokeLinecap={donutSegments.length === 1 ? 'round' : 'butt'}
                  strokeDasharray={`${seg.length} ${donutCircumference}`}
                  strokeDashoffset={-seg.offset}
                  transform="rotate(-90 70 70)"
                />
              ))}
            </svg>
            <div className="svg-donut-center">
              <strong style={{ color: activeCategoryColor.text }}>{statsPresentPercent}%</strong>
              <small>Hadir</small>
            </div>
          </div>
        </div>
        <div className="progress-legend">
          <div>
            <span><i style={{ background: activeCategoryColor.main }}/>Sudah hadir</span>
            <strong>{statsPresent} ({statsPresentPercent}%)</strong>
          </div>
          <div>
            <span><i className="legend-gray"/>Belum hadir</span>
            <strong>{statsAbsent} ({statsAbsentPercent}%)</strong>
          </div>
        </div>
      </section>
    </div>
    <section className="panel recent-panel">
      <div className="panel-heading"><div><h3>Aktivitas check-in terbaru</h3><p>Daftar tamu yang terakhir melakukan check-in.</p></div><button type="button" className="action-pill action-pill--info" onClick={() => onNavigate('guests')}>Lihat semua <ArrowUpRight size={15}/></button></div>
      <GuestTable guests={recent} compact/>
    </section>

    {selectedCategoryModal && (
      <div className="modal-backdrop" onClick={() => setSelectedCategoryModal(null)}>
        <div className="modal category-guests-modal" onClick={event => event.stopPropagation()}>
          <div className="modal-head">
            <div>
              <h2>Tamu Kategori {selectedCategoryModal}</h2>
              <p>
                {modalCategoryPresent} sudah hadir · {modalCategoryTotal - modalCategoryPresent} belum hadir · Total {modalCategoryTotal} tamu ({modalCategoryTotal ? Math.round((modalCategoryPresent / modalCategoryTotal) * 100) : 0}% hadir)
              </p>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={() => setSelectedCategoryModal(null)}
              aria-label="Tutup daftar kategori"
            >
              <X size={19} />
            </button>
          </div>

          <div className="category-modal-filters">
            <button
              type="button"
              className={`action-pill ${categoryModalStatus === 'all' ? 'action-pill--primary' : 'action-pill--soft'}`}
              onClick={() => setCategoryModalStatus('all')}
            >
              Semua ({modalCategoryTotal})
            </button>
            <button
              type="button"
              className={`action-pill ${categoryModalStatus === 'Hadir' ? 'action-pill--primary' : 'action-pill--soft'}`}
              onClick={() => setCategoryModalStatus('Hadir')}
            >
              Sudah Hadir ({modalCategoryPresent})
            </button>
            <button
              type="button"
              className={`action-pill ${categoryModalStatus === 'Belum hadir' ? 'action-pill--warning' : 'action-pill--soft'}`}
              onClick={() => setCategoryModalStatus('Belum hadir')}
            >
              Belum Hadir ({modalCategoryTotal - modalCategoryPresent})
            </button>
          </div>

          <div className="category-modal-list">
            {modalCategoryGuests.length === 0 ? (
              <div className="notif-empty">Tidak ada tamu pada status ini.</div>
            ) : (
              modalCategoryGuests.map(guest => (
                <div className="category-modal-row" key={guest.id}>
                  <div className="category-modal-person">
                    <strong>{guest.name}</strong>
                    <span>
                      {guest.invitationCode}
                      {guest.institution ? ` · ${guest.institution}` : ''}
                    </span>
                  </div>
                  <div className="category-modal-actions">
                    <StatusBadge status={guest.status} />
                    <button
                      type="button"
                      className="action-pill action-pill--info"
                      onClick={() => {
                        setSelectedCategoryModal(null)
                        onInvite(guest)
                      }}
                    >
                      <QrCode size={13} /> QR
                    </button>
                    {guest.status === 'Belum hadir' && (
                      <button
                        type="button"
                        className="action-pill action-pill--primary"
                        onClick={() => onCheckin(guest.id)}
                      >
                        Check-in
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setSelectedCategoryModal(null)}
            >
              Tutup
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                const targetCategory = selectedCategoryModal
                setSelectedCategoryModal(null)
                onOpenCategoryInGuests(targetCategory)
              }}
            >
              Buka di Data Tamu <ArrowUpRight size={15} />
            </button>
          </div>
        </div>
      </div>
    )}
  </>
}

function extractCodeFromQr(rawText: string) {
  const trimmed = rawText.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    const inviteParam = parsed.searchParams.get('invite') || parsed.searchParams.get('code')
    if (inviteParam) return inviteParam.trim()
    const segments = parsed.pathname.split('/').filter(Boolean)
    const undanganIdx = segments.findIndex(seg => seg.toLowerCase() === 'undangan')
    if (undanganIdx >= 0 && segments[undanganIdx + 1]) {
      return decodeURIComponent(segments[undanganIdx + 1]).trim()
    }
    if (segments.length > 0) return decodeURIComponent(segments[segments.length - 1]).trim()
  } catch {
    // Bukan URL, gunakan teks mentah sebagai kode/token undangan.
  }
  return trimmed
}

function Checkin({
  guests,
  search,
  setSearch,
  onCheckin,
  onAdd
}: {
  guests: Guest[]
  search: string
  setSearch: (s: string) => void
  onCheckin: (id: string) => void
  onAdd: () => void
}) {
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'success' | 'warning' | 'error'
    text: string
  } | null>(null)
  const lastScanRef = useRef<{ value: string; time: number }>({ value: '', time: 0 })
  const guestsRef = useRef(guests)
  guestsRef.current = guests
  const onCheckinRef = useRef(onCheckin)
  onCheckinRef.current = onCheckin

  useEffect(() => {
    if (!cameraOpen) return
    let cancelled = false
    let started = false
    const scanner = new Html5Qrcode('admin-qr-reader')

    async function startCamera() {
      setCameraError('')
      try {
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (cancelled) return
            const now = Date.now()
            if (
              lastScanRef.current.value === decodedText &&
              now - lastScanRef.current.time < 2500
            ) {
              return
            }
            lastScanRef.current = { value: decodedText, time: now }

            const extracted = extractCodeFromQr(decodedText).toLowerCase()
            const rawLower = decodedText.trim().toLowerCase()
            const matched = guestsRef.current.find(g =>
              g.invitationCode.trim().toLowerCase() === extracted ||
              g.invitationCode.trim().toLowerCase() === rawLower ||
              (g.inviteToken && g.inviteToken.trim().toLowerCase() === extracted) ||
              (g.inviteToken && g.inviteToken.trim().toLowerCase() === rawLower) ||
              g.id.toLowerCase() === extracted
            )

            if (!matched) {
              setScanFeedback({
                type: 'error',
                text: `QR Code "${extractCodeFromQr(decodedText)}" tidak ditemukan pada event aktif.`
              })
              return
            }

            if (matched.status === 'Hadir') {
              setScanFeedback({
                type: 'warning',
                text: `${matched.name} (${matched.category}) sudah tercatat hadir sebelumnya.`
              })
              return
            }

            onCheckinRef.current(matched.id)
            setScanFeedback({
              type: 'success',
              text: `Berhasil check-in: ${matched.name} (${matched.category}).`
            })
          },
          () => {}
        )
        started = true
      } catch {
        if (!cancelled) {
          setCameraError(
            'Kamera tidak dapat dibuka. Pastikan izin kamera pada browser sudah diizinkan.'
          )
        }
      }
    }

    void startCamera()

    return () => {
      cancelled = true
      if (started) {
        void scanner.stop().catch(() => {})
      }
    }
  }, [cameraOpen])

  const results = guests
    .filter(g =>
      g.name.toLowerCase().includes(search.toLowerCase()) ||
      g.invitationCode.toLowerCase().includes(search.toLowerCase()) ||
      g.category.toLowerCase().includes(search.toLowerCase())
    )
    .slice(0, 6)

  return <div className="checkin-page">
    <div className="checkin-intro"><div className="checkin-icon"><ScanLine size={26}/></div><div><h2>Meja registrasi tamu</h2><p>Cari nama atau pindai QR Code undangan untuk mencatat kehadiran.</p></div><span className="live-indicator"><i/> Siap digunakan</span></div>
    <div className="checkin-layout">
      <section className="panel search-panel"><div className="panel-heading"><div><h3>Verifikasi undangan</h3><p>Masukkan nama, kategori, atau nomor undangan tamu.</p></div></div>
        <div className="large-search"><Search size={21}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari nama tamu / nomor undangan..."/>{search && <button type="button" onClick={() => setSearch('')}><X size={17}/></button>}</div>
        <div className="search-hint"><Info size={15}/> Pencarian akan menampilkan data tamu yang cocok.</div>
        <div className="result-heading"><strong>Hasil pencarian</strong><span>{results.length} tamu ditemukan</span></div>
        {results.length ? results.map(g => <div className="checkin-result" key={g.id}><div className="guest-avatar">{g.name.split(' ').slice(0,2).map(n=>n[0]).join('').toUpperCase()}</div><div className="result-copy"><strong>{g.name}</strong><span>{g.invitationCode}{g.institution ? ` · ${g.institution}` : ''}</span><div><CategoryBadge category={g.category}/></div></div>{g.status === 'Hadir' ? <span className="already-checkin"><Check size={14}/> Sudah hadir</span> : <button type="button" className="action-pill action-pill--primary" onClick={() => onCheckin(g.id)}>Check-in</button>}</div>) : <div className="empty-state"><Users size={25}/><strong>Tamu tidak ditemukan</strong><span>Coba periksa ejaan atau tambahkan sebagai tamu baru.</span><button type="button" className="btn-primary" onClick={onAdd}><Plus size={16}/> Tambah tamu baru</button></div>}
        <div className="walkin-box"><div><UserPlus size={18}/><span><strong>Tamu belum terdaftar?</strong><small>Catat tamu walk-in secara langsung.</small></span></div><button type="button" className="action-pill action-pill--info" onClick={onAdd}><Plus size={15}/> Tambah tamu</button></div>
      </section>
      <aside className="scan-side">
        <section className="panel qr-panel">
          {cameraOpen ? (
            <div className="admin-qr-scanner-box">
              <div id="admin-qr-reader" />
            </div>
          ) : (
            <div className="qr-illustration"><QrCode size={72}/><span className="scan-line"/></div>
          )}
          <h3>Scan QR Code</h3>
          <p>Pindai QR Code undangan tamu langsung dengan kamera untuk mencatat kehadiran secara otomatis.</p>
          {cameraError && (
            <div className="qr-feedback qr-feedback--error" role="alert">
              <AlertCircle size={15} /> {cameraError}
            </div>
          )}
          {scanFeedback && (
            <div className={`qr-feedback qr-feedback--${scanFeedback.type}`} role="status">
              {scanFeedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              <span>{scanFeedback.text}</span>
            </div>
          )}
          <button
            type="button"
            className={`full ${cameraOpen ? 'action-pill action-pill--danger action-pill--lg' : 'btn-primary'}`}
            onClick={() => {
              setScanFeedback(null)
              setCameraError('')
              setCameraOpen(open => !open)
            }}
          >
            {cameraOpen ? (
              <><X size={16}/> Hentikan Kamera</>
            ) : (
              <><Camera size={16}/> Mulai Scan Kamera</>
            )}
          </button>
        </section>
        <section className="panel quick-info"><h3>Petunjuk check-in</h3><div><span className="step-number">1</span><p>Klik "Mulai Scan Kamera" lalu arahkan kamera ke QR Code undangan, atau cari nama tamu secara manual.</p></div><div><span className="step-number">2</span><p>Pastikan nama dan kategori tamu sesuai dengan data undangan.</p></div><div><span className="step-number">3</span><p>Kehadiran otomatis tersimpan setelah QR terdeteksi atau saat tombol Check-in ditekan.</p></div></section>
      </aside>
    </div>
  </div>
}


function getGuestColumnText(guest: Guest, colKey: string): string {
  if (colKey === 'name') return guest.name
  if (colKey === 'institution') return guest.institution || '—'
  if (colKey === 'category') return guest.category
  if (colKey === 'source') return guest.source
  if (colKey === 'status') return guest.status
  if (colKey === 'invitationCode') return guest.invitationCode
  if (colKey === 'checkedInAt') {
    return guest.checkedInAt
      ? new Date(guest.checkedInAt).toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      : '—'
  }
  if (colKey.startsWith('field:')) {
    const fieldId = colKey.slice(6)
    return formatResponseValue(guest.customResponses?.[fieldId])
  }
  return '—'
}

const IMPORTED_FIELD_LABELS: Record<string, string> = {
  no_asal: 'No. Asal',
  sumber_data: 'Sumber Data',
  dufah: "Duf'ah",
  almamater: 'Almamater',
  kab_kota: 'Kab./Kota',
  alamat_lengkap: 'Alamat Lengkap',
  ttl: 'TTL',
  no_telepon: 'No. Telepon',
  donasi_multaqo: 'Donasi Multaqo (rb)',
  kta: 'KTA (rb)',
  foto_kta: 'Foto KTA',
}

function formatCustomFieldLabel(key: string): string {
  if (IMPORTED_FIELD_LABELS[key]) return IMPORTED_FIELD_LABELS[key]
  return key
    .split('_')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

const CORE_GUEST_COLUMNS: DynamicColumnDef[] = [
  { key: 'name', label: 'Nama Tamu' },
  { key: 'institution', label: 'Instansi' },
  { key: 'category', label: 'Kategori' },
  { key: 'source', label: 'Sumber' },
  { key: 'status', label: 'Status' },
  { key: 'checkedInAt', label: 'Waktu Check-in' },
]

function GuestsPage({
  guests,
  totalGuestsCount,
  categories,
  search,
  setSearch,
  statusFilter,
  setStatusFilter,
  categoryFilter,
  setCategoryFilter,
  onCheckin,
  onDelete,
  onAdd,
  onInvite,
  onImport,
  onExport,
  showImport,
  eventId,
  activeEvent,
  onTableConfigSaved,
  onCloseImport,
  onImported
}: {
  guests: Guest[]
  totalGuestsCount: number
  categories: string[]
  search: string
  setSearch: (s: string) => void
  statusFilter: 'all' | 'Hadir' | 'Belum hadir'
  setStatusFilter: (status: 'all' | 'Hadir' | 'Belum hadir') => void
  categoryFilter: string
  setCategoryFilter: (category: string) => void
  onCheckin: (id: string) => void
  onDelete: (ids: string[]) => void
  onAdd: () => void
  onInvite: (guest: Guest) => void
  onImport: () => void
  onExport: () => void
  showImport: boolean
  eventId: string
  activeEvent: ActiveEvent | null
  onTableConfigSaved: (prefs: TableColumnPreference[]) => void
  onCloseImport: () => void
  onImported: () => Promise<void>
}) {
  const [customFilters, setCustomFilters] = useState<Record<string, string>>({})
  const [showColumnModal, setShowColumnModal] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)

  useEffect(() => {
    setCustomFilters({})
  }, [eventId])

  const formFields: FormField[] = useMemo(
    () => normalizeFormSchema(activeEvent?.form_schema).filter(f => f.enabled !== false),
    [activeEvent?.form_schema]
  )

  const dropdownFilterFields = useMemo(
    () => formFields.filter(f => (f.type === 'select' || f.type === 'radio') && (f.options?.length ?? 0) > 0),
    [formFields]
  )

  const allColumns: DynamicColumnDef[] = useMemo(() => {
    const formCols: DynamicColumnDef[] = formFields
      .filter(f => f.id !== 'nama_lengkap')
      .map(f => ({
        key: `field:${f.id}`,
        label: f.label,
        isCustom: true,
      }))

    const knownKeys = new Set(formFields.map(f => f.id))
    const extraKeys = new Set<string>()
    for (const g of guests) {
      if (!g.customResponses) continue
      for (const k of Object.keys(g.customResponses)) {
        if (k !== 'nama_lengkap' && !knownKeys.has(k)) {
          extraKeys.add(k)
        }
      }
    }

    const extraCols: DynamicColumnDef[] = Array.from(extraKeys).map(k => ({
      key: `field:${k}`,
      label: formatCustomFieldLabel(k),
      isCustom: true,
    }))

    return [...CORE_GUEST_COLUMNS, ...formCols, ...extraCols]
  }, [formFields, guests])

  const columnPreferences: TableColumnPreference[] = useMemo(() => {
    const fromDb = normalizeTableConfig(activeEvent?.table_config).columns
    if (fromDb && fromDb.length > 0) return fromDb
    if (eventId) {
      try {
        const cached = window.localStorage.getItem(`eventcheckrijan:table-config:${eventId}`)
        if (cached) {
          const parsed = normalizeTableConfig(JSON.parse(cached)).columns
          if (parsed && parsed.length > 0) return parsed
        }
      } catch {
        // Abaikan error localStorage
      }
    }
    return []
  }, [activeEvent?.table_config, eventId])

  const visibleColumns: DynamicColumnDef[] = useMemo(() => {
    if (columnPreferences.length === 0) {
      // Default: tampilkan kolom inti (kecuali institution jika belum diatur, atau tampilkan semua kolom form custom)
      return allColumns.filter(col => col.key !== 'institution')
    }
    const prefMap = new Map(columnPreferences.map(p => [p.key, p]))
    return [...allColumns]
      .sort((a, b) => {
        const pa = prefMap.get(a.key)
        const pb = prefMap.get(b.key)
        if (pa && pb) return pa.order - pb.order
        if (pa) return -1
        if (pb) return 1
        return 0
      })
      .filter(col => prefMap.get(col.key)?.visible ?? true)
  }, [allColumns, columnPreferences])

  const displayedGuests = useMemo(() => {
    const activeEntries = Object.entries(customFilters).filter(([, val]) => val && val !== 'all')
    if (activeEntries.length === 0) return guests
    return guests.filter(g =>
      activeEntries.every(([fieldId, expected]) => {
        const actual = g.customResponses?.[fieldId]
        return String(actual ?? '') === expected
      })
    )
  }, [guests, customFilters])

  const activeCustomFilterCount = Object.values(customFilters).filter(v => v && v !== 'all').length
  const activeFilterCount = (statusFilter !== 'all' ? 1 : 0) + (categoryFilter !== 'all' ? 1 : 0) + activeCustomFilterCount
  const [filterOpen, setFilterOpen] = useState(activeFilterCount > 0)

  useEffect(() => {
    if (activeFilterCount > 0) setFilterOpen(true)
  }, [activeFilterCount])

  async function handleDynamicExport(format: 'xlsx' | 'csv', scope: 'active' | 'all') {
    setExportMenuOpen(false)
    const cols = scope === 'active' ? visibleColumns : allColumns
    const safeEvent = (activeEvent?.name || 'eventcheckrijan')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    const filename = `${safeEvent}-tamu-${scope === 'active' ? 'kolom-aktif' : 'semua-kolom'}`

    if (format === 'csv') {
      const escapeCsv = (val: string) => {
        const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val
        return `"${safe.replace(/"/g, '""')}"`
      }
      const header = ['No', ...cols.map(c => c.label)].map(escapeCsv).join(',')
      const rows = displayedGuests.map((g, idx) =>
        [String(idx + 1), ...cols.map(c => getGuestColumnText(g, c.key))].map(escapeCsv).join(',')
      )
      const csvContent = '\uFEFF' + [header, ...rows].join('\r\n')
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${filename}.csv`
      a.click()
      URL.revokeObjectURL(url)
      return
    }

    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'EventCheckRijan'
    const ws = workbook.addWorksheet('Data Tamu')
    const headerRow = ws.addRow(['No', ...cols.map(c => c.label)])
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF168456' } }

    displayedGuests.forEach((g, idx) => {
      ws.addRow([idx + 1, ...cols.map(c => getGuestColumnText(g, c.key))])
    })

    ws.columns.forEach((col, idx) => {
      col.width = idx === 0 ? 6 : 22
    })

    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${filename}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <div className="toolbar-row">
        <div className="toolbar-search">
          <Search size={17} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Cari nama, kode, atau isian form tamu..."
          />
          {search && (
            <button type="button" className="toolbar-clear-btn" onClick={() => setSearch('')} aria-label="Bersihkan pencarian">
              <X size={15} />
            </button>
          )}
        </div>

        <button type="button" className="action-pill action-pill--soft action-pill--lg" onClick={() => setShowColumnModal(true)}>
          <SlidersHorizontal size={16} /> Atur Kolom
        </button>

        <button type="button" className="action-pill action-pill--info action-pill--lg" onClick={onImport}>
          <Upload size={16} /> Import Excel/CSV
        </button>

        <div className="export-dropdown-wrap">
          <button
            type="button"
            className="action-pill action-pill--violet action-pill--lg"
            onClick={() => setExportMenuOpen(prev => !prev)}
            aria-expanded={exportMenuOpen}
          >
            <Download size={16} /> Export
          </button>

          {exportMenuOpen && (
            <div className="export-dropdown-menu">
              <button type="button" onClick={() => void handleDynamicExport('xlsx', 'active')}>
                Excel (.xlsx) — Kolom Aktif
              </button>
              <button type="button" onClick={() => void handleDynamicExport('xlsx', 'all')}>
                Excel (.xlsx) — Semua Kolom
              </button>
              <button type="button" onClick={() => void handleDynamicExport('csv', 'active')}>
                CSV (.csv) — Kolom Aktif
              </button>
              <button type="button" onClick={() => void handleDynamicExport('csv', 'all')}>
                CSV (.csv) — Semua Kolom
              </button>
              <div className="export-dropdown-divider" />
              <button type="button" onClick={() => { setExportMenuOpen(false); onExport() }}>
                Buka Halaman Laporan Lengkap
              </button>
            </div>
          )}
        </div>

        <button type="button" className="btn-primary" onClick={onAdd}>
          <Plus size={16} /> Tambah tamu
        </button>
      </div>

      {showColumnModal && eventId && (
        <ColumnSettingsModal
          eventId={eventId}
          allColumns={allColumns}
          initialPreferences={columnPreferences}
          onClose={() => setShowColumnModal(false)}
          onSaved={onTableConfigSaved}
        />
      )}

      {showImport && eventId && (
        <GuestImportModal
          eventId={eventId}
          existingGuests={guests}
          onClose={onCloseImport}
          onImported={onImported}
        />
      )}

      <section className="panel guest-list-panel">
        <div className="panel-heading panel-heading--wrap guest-list-header">
          <div className="guest-list-title-block">
            <div className="guest-list-title-row">
              <h3>Daftar seluruh tamu</h3>
              <span className="guest-count-pill">
                <Users size={12} /> {displayedGuests.length} / {totalGuestsCount} tamu
              </span>
            </div>
            <p>
              Kelola undangan, status kehadiran, dan isian form tamu pada acara aktif
              {categoryFilter !== 'all' ? ` · Kategori: ${categoryFilter}` : ''}
              {statusFilter !== 'all' ? ` · Status: ${statusFilter}` : ''}
            </p>
          </div>
          <button
            type="button"
            className={`action-pill ${filterOpen || activeFilterCount > 0 ? 'action-pill--primary' : 'action-pill--soft'}`}
            onClick={() => setFilterOpen(open => !open)}
            aria-expanded={filterOpen}
          >
            <Filter size={14} /> Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        {filterOpen && (
          <div className="guest-filter-bar">
            <div className="guest-filter-group">
              <span className="guest-filter-label">Status kehadiran:</span>
              <div className="guest-filter-chips">
                <button
                  type="button"
                  className={`action-pill ${statusFilter === 'all' ? 'action-pill--primary' : 'action-pill--soft'}`}
                  onClick={() => setStatusFilter('all')}
                >
                  Semua
                </button>
                <button
                  type="button"
                  className={`action-pill ${statusFilter === 'Hadir' ? 'action-pill--primary' : 'action-pill--soft'}`}
                  onClick={() => setStatusFilter('Hadir')}
                >
                  Sudah Hadir
                </button>
                <button
                  type="button"
                  className={`action-pill ${statusFilter === 'Belum hadir' ? 'action-pill--warning' : 'action-pill--soft'}`}
                  onClick={() => setStatusFilter('Belum hadir')}
                >
                  Belum Hadir
                </button>
              </div>
            </div>

            <div className="guest-filter-group">
              <label className="guest-filter-label" htmlFor="guest-category-filter">Kategori:</label>
              <select
                id="guest-category-filter"
                className="stats-category-select"
                value={categoryFilter}
                onChange={event => setCategoryFilter(event.target.value)}
              >
                <option value="all">Semua Kategori</option>
                {categories.map(category => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>

            {dropdownFilterFields.map(field => (
              <div key={field.id} className="guest-filter-group">
                <label className="guest-filter-label" htmlFor={`custom-filter-${field.id}`}>{field.label}:</label>
                <select
                  id={`custom-filter-${field.id}`}
                  className="stats-category-select"
                  value={customFilters[field.id] || 'all'}
                  onChange={e => setCustomFilters(prev => ({ ...prev, [field.id]: e.target.value }))}
                >
                  <option value="all">Semua {field.label}</option>
                  {(field.options || []).map((opt, idx) => (
                    <option key={idx} value={opt}>{opt}</option>
                  ))}
                </select>
              </div>
            ))}

            {activeFilterCount > 0 && (
              <button
                type="button"
                className="action-pill action-pill--danger"
                onClick={() => {
                  setStatusFilter('all')
                  setCategoryFilter('all')
                  setCustomFilters({})
                }}
              >
                <RotateCcw size={13} /> Reset filter
              </button>
            )}
          </div>
        )}

        <GuestTable
          guests={displayedGuests}
          orderedCategories={categories}
          visibleColumns={visibleColumns}
          onCheckin={onCheckin}
          onInvite={onInvite}
          onDelete={onDelete}
        />
      </section>
    </>
  )
}
function GuestTable({
  guests,
  orderedCategories,
  visibleColumns,
  compact = false,
  onCheckin,
  onInvite,
  onDelete
}: {
  guests: Guest[]
  orderedCategories?: string[]
  visibleColumns?: DynamicColumnDef[]
  compact?: boolean
  onCheckin?: (id: string) => void
  onInvite?: (guest: Guest) => void
  onDelete?: (ids: string[]) => void
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  useEffect(() => {
    setSelectedIds(current =>
      current.filter(id => guests.some(g => g.id === id))
    )
  }, [guests])

  const allSelected =
    guests.length > 0 &&
    guests.every(g => selectedIds.includes(g.id))

  function toggleGuest(id: string) {
    setSelectedIds(current =>
      current.includes(id)
        ? current.filter(item => item !== id)
        : [...current, id]
    )
  }

  function toggleAll() {
    setSelectedIds(allSelected ? [] : guests.map(g => g.id))
  }

  const columnsToRender: DynamicColumnDef[] = visibleColumns ?? (
    compact
      ? [
          { key: 'name', label: 'Nama Tamu' },
          { key: 'category', label: 'Kategori' },
          { key: 'status', label: 'Status' },
          { key: 'checkedInAt', label: 'Waktu' },
        ]
      : [
          { key: 'name', label: 'Nama Tamu' },
          { key: 'category', label: 'Kategori' },
          { key: 'source', label: 'Sumber' },
          { key: 'status', label: 'Status' },
          { key: 'checkedInAt', label: 'Waktu' },
        ]
  )

  return (
    <div>
      {!compact && onDelete && (
        <div className={`table-selection-toolbar table-selection-card ${selectedIds.length > 0 ? 'has-selection' : ''}`}>
          <div className="table-selection-left">
            <label className="custom-checkbox-label">
              <span className="custom-checkbox">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                />
                <span className="custom-checkbox-box" aria-hidden="true">
                  <Check size={12} strokeWidth={3} />
                </span>
              </span>
              <span className="custom-checkbox-text">Pilih semua</span>
            </label>

            <span className={`selection-count-badge ${selectedIds.length > 0 ? 'is-active' : ''}`}>
              {selectedIds.length} tamu dipilih
            </span>
          </div>

          <div className="table-selection-actions">
            <button
              type="button"
              className="action-pill action-pill--danger"
              disabled={selectedIds.length === 0}
              onClick={() => {
                onDelete(selectedIds)
                setSelectedIds([])
              }}
            >
              Hapus yang dipilih
            </button>

            <button
              type="button"
              className="action-pill action-pill--danger-outline"
              disabled={guests.length === 0}
              onClick={() => onDelete(guests.map(g => g.id))}
            >
              Hapus semua
            </button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {!compact && <th>PILIH</th>}
              {columnsToRender.map(col => (
                <th key={col.key}>{col.label.toUpperCase()}</th>
              ))}
              {!compact && <th>AKSI</th>}
            </tr>
          </thead>

          <tbody>
            {guests.map(g => {
              const isSelected = selectedIds.includes(g.id)
              return (
              <tr key={g.id} className={isSelected ? 'is-selected' : ''}>
                {!compact && (
                  <td>
                    <label className="custom-checkbox-label custom-checkbox-label--solo" aria-label={`Pilih ${g.name}`}>
                      <span className="custom-checkbox">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleGuest(g.id)}
                        />
                        <span className="custom-checkbox-box" aria-hidden="true">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      </span>
                    </label>
                  </td>
                )}

                {columnsToRender.map(col => {
                  if (col.key === 'name') {
                    return (
                      <td key={col.key}>
                        <div className="table-person">
                          <div className="guest-avatar">
                            {g.name.split(' ').slice(0, 2).map(n => n[0]).join('').toUpperCase()}
                          </div>
                          <div>
                            <strong>{g.name}</strong>
                            <small>{g.invitationCode}</small>
                          </div>
                        </div>
                      </td>
                    )
                  }
                  if (col.key === 'category') {
                    return (
                      <td key={col.key}>
                        <CategoryBadge category={g.category} orderedCategories={orderedCategories} />
                      </td>
                    )
                  }
                  if (col.key === 'source') {
                    return (
                      <td key={col.key}>
                        <span className="source-label">{g.source}</span>
                      </td>
                    )
                  }
                  if (col.key === 'status') {
                    return (
                      <td key={col.key}>
                        <StatusBadge status={g.status} />
                      </td>
                    )
                  }
                  if (col.key === 'checkedInAt') {
                    return (
                      <td key={col.key}>
                        <span className="time-label">{getGuestColumnText(g, 'checkedInAt')}</span>
                      </td>
                    )
                  }
                  return (
                    <td key={col.key}>
                      <span>{getGuestColumnText(g, col.key)}</span>
                    </td>
                  )
                })}

                {!compact && (
                  <td>
                    <div className="table-actions">
                      {onInvite && (
                        <button
                          type="button"
                          className="action-pill action-pill--info"
                          onClick={() => onInvite(g)}
                        >
                          <QrCode size={13} /> Undangan / QR
                        </button>
                      )}

                      {g.status === 'Belum hadir' && onCheckin && (
                        <button
                          type="button"
                          className="action-pill action-pill--primary"
                          onClick={() => onCheckin(g.id)}
                        >
                          <Check size={13} /> Check-in
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
              )
            })}
          </tbody>
        </table>

        {!guests.length && (
          <div className="empty-table">
            Tidak ada data tamu yang cocok.
          </div>
        )}
      </div>
    </div>
  )
}

function CategoryBadge({ category, orderedCategories }: { category: GuestCategory; orderedCategories?: string[] }) {
  const color = getCategoryColor(category, orderedCategories)
  return (
    <span
      className="category-badge category-badge--colored"
      style={{
        background: color.soft,
        color: color.text,
        borderColor: color.border
      }}
    >
      {(category === 'VVIP' || category === 'VIP') ? (
        <Crown size={11} />
      ) : (
        <i className="category-badge-dot" style={{ background: color.main }} />
      )}
      {category}
    </span>
  )
}
function StatusBadge({ status }: { status: Guest['status'] }) { return <span className={`status-badge ${status === 'Hadir' ? 'present' : 'absent'}`}><i/>{status}</span> }



function Reports({
  guests,
  present,
  activeEvent,
  brandingAssets
}: {
  guests: Guest[]
  present: number
  activeEvent: ActiveEvent | null
  brandingAssets: BrandingAsset[]
}) {
  const [reportFilter, setReportFilter] = useState<
    'all' | 'present' | 'absent'
  >('all')

  const categories = Array.from(
    new Set(guests.map(guest => guest.category.trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'id'))

  const filterLabels = {
    all: 'Semua Tamu',
    present: 'Hadir',
    absent: 'Belum Hadir'
  }

  const filteredGuests = guests.filter(guest => {
    if (reportFilter === 'present') {
      return guest.status === 'Hadir'
    }

    if (reportFilter === 'absent') {
      return guest.status === 'Belum hadir'
    }

    return true
  })

  const eventName = activeEvent?.name || 'EventCheckRijan'
  const eventDate = activeEvent?.event_date
    ? new Date(
        activeEvent.event_date + (
          activeEvent.event_date.length === 10 ? 'T00:00:00' : ''
        )
      ).toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'long',
        year: 'numeric'
      })
    : '-'

  const safeFileName = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')

  const fileName = `${safeFileName(eventName)}-${reportFilter}`

  const formatCheckIn = (value?: string) => {
    if (!value) return '-'

    const date = new Date(value)

    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString('id-ID')
  }

  // EXPORT EXCEL
  const exportExcel = async () => {
    try {
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'EventCheckRijan'
      workbook.created = new Date()

      const worksheet = workbook.addWorksheet('Laporan Tamu')

      const reportLogos = brandingAssets.filter(asset => asset.show_on_report).slice(0, 4)
      let lastLogoRow = 0
      await Promise.all(reportLogos.map(async (asset, index) => {
        const image = await loadBrandingImage(asset.url)
        if (!image) return
        const row = 1 + index
        try {
          const imageId = workbook.addImage({ base64: image.data.split(',')[1], extension: 'png' })
          const scale = Math.min(100 / image.width, 55 / image.height)
          worksheet.addImage(imageId, { tl: { col: 0, row: row - 1 }, ext: { width: image.width * scale, height: image.height * scale }, editAs: 'absolute' })
          worksheet.getRow(row).height = 45
          lastLogoRow = Math.max(lastLogoRow, row)
        } catch {
          // Abaikan logo yang gagal tanpa membatalkan ekspor.
        }
      }))

      worksheet.columns = [
        { key: 'number', width: 8 },
        { key: 'name', width: 28 },
        { key: 'institution', width: 25 },
        { key: 'category', width: 14 },
        { key: 'group', width: 24 },
        { key: 'code', width: 20 },
        { key: 'status', width: 18 },
        { key: 'checkin', width: 25 },
        { key: 'source', width: 16 }
      ]

      const titleRow = lastLogoRow + 1
      worksheet.mergeCells(titleRow, 1, titleRow, 9)
      worksheet.getCell(titleRow, 1).value = 'LAPORAN KEHADIRAN TAMU'
      worksheet.getCell(titleRow, 1).font = {
        bold: true,
        size: 16
      }

      worksheet.getCell(titleRow + 1, 1).value = 'Nama Acara'
      worksheet.getCell(titleRow + 1, 2).value = eventName
      worksheet.getCell(titleRow + 2, 1).value = 'Tanggal Acara'
      worksheet.getCell(titleRow + 2, 2).value = eventDate
      worksheet.getCell(titleRow + 3, 1).value = 'Jenis Laporan'
      worksheet.getCell(titleRow + 3, 2).value = filterLabels[reportFilter]
      worksheet.getCell(titleRow + 4, 1).value = 'Jumlah Tamu'
      worksheet.getCell(titleRow + 4, 2).value = filteredGuests.length

      const headerRow = worksheet.addRow([
        'No',
        'Nama Tamu',
        'Instansi',
        'Kategori',
        'Kelompok Tamu',
        'Kode Undangan',
        'Status',
        'Waktu Check-in',
        'Sumber'
      ])

      headerRow.font = {
        bold: true,
        color: { argb: 'FFFFFFFF' }
      }

      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF26352D' }
      }

      filteredGuests.forEach((guest, index) => {
        worksheet.addRow([
          index + 1,
          guest.name,
          guest.institution || '-',
          guest.category,
          guest.guestGroup || '-',
          guest.invitationCode,
          guest.status,
          formatCheckIn(guest.checkedInAt),
          guest.source
        ])
      })

      worksheet.views = [
        { state: 'frozen', ySplit: headerRow.number }
      ]

      const buffer = await workbook.xlsx.writeBuffer()

      const blob = new Blob([buffer as BlobPart], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      })

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      link.href = url
      link.download = `${fileName}.xlsx`
      link.click()

      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('Gagal ekspor Excel:', error)
      alert('Gagal membuat file Excel.')
    }
  }

  // EXPORT PDF
  const exportPDF = async () => {
    try {
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      })

      const reportLogos = brandingAssets.filter(asset => asset.show_on_report).slice(0, 4)
      const images = await Promise.all(reportLogos.map(asset => loadBrandingImage(asset.url)))
      images.forEach((image, index) => {
        if (!image) return
        const scale = Math.min(24 / image.width, 18 / image.height)
        try {
          pdf.addImage(image.data, 'PNG', 160 + index * 28, 34, image.width * scale, image.height * scale)
        } catch {
          // Abaikan logo yang gagal tanpa membatalkan ekspor.
        }
      })

      const textTop = 15
      pdf.setFontSize(16)
      pdf.text('LAPORAN KEHADIRAN TAMU', 14, textTop)

      pdf.setFontSize(10)
      pdf.text(`Nama Acara: ${eventName}`, 14, textTop + 8)
      pdf.text(`Tanggal Acara: ${eventDate}`, 14, textTop + 14)
      pdf.text(
        `Jenis Laporan: ${filterLabels[reportFilter]}`,
        150,
        textTop + 8
      )
      pdf.text(
        `Jumlah Tamu: ${filteredGuests.length}`,
        150,
        textTop + 14
      )

      autoTable(pdf, {
        startY: images.some(Boolean) ? 56 : textTop + 21,
        head: [[
          'No',
          'Nama Tamu',
          'Instansi',
          'Kategori',
          'Kelompok',
          'Kode Undangan',
          'Status',
          'Waktu Check-in',
          'Sumber'
        ]],
        body: filteredGuests.map((guest, index) => [
          index + 1,
          guest.name,
          guest.institution || '-',
          guest.category,
          guest.guestGroup || '-',
          guest.invitationCode,
          guest.status,
          formatCheckIn(guest.checkedInAt),
          guest.source
        ]),
        theme: 'grid',
        styles: {
          fontSize: 7,
          cellPadding: 2,
          overflow: 'linebreak'
        },
        headStyles: {
          fillColor: [38, 53, 45],
          textColor: 255
        },
        margin: {
          left: 10,
          right: 10
        }
      })

      pdf.save(`${fileName}.pdf`)
    } catch (error) {
      console.error('Gagal ekspor PDF:', error)
      alert('Gagal membuat file PDF.')
    }
  }

  return (
    <>
      <div className="stats-grid">
        <StatCard
          label="Total tamu"
          value={String(guests.length)}
          note="Seluruh kategori"
          icon={Users}
          tone="blue"
        />

        <StatCard
          label="Hadir"
          value={String(present)}
          note="Check-in tercatat"
          icon={UserCheck}
          tone="green"
        />

        <StatCard
          label="Belum hadir"
          value={String(guests.length - present)}
          note="Belum check-in"
          icon={UserRoundX}
          tone="amber"
        />

        <StatCard
          label="Persentase hadir"
          value={`${guests.length ? Math.round(present / guests.length * 100) : 0}%`}
          note="Dari total tamu"
          icon={ChartNoAxesCombined}
          tone="violet"
        />
      </div>

      <section className="panel report-panel">
        <div className="panel-heading">
          <div>
            <h3>Rekap berdasarkan kategori</h3>
            <p>
              Distribusi kehadiran setiap kategori tamu.
            </p>
          </div>
        </div>

        {categories.map(cat => {
          const total = guests.filter(
            guest => guest.category === cat
          ).length

          const checked = guests.filter(
            guest =>
              guest.category === cat &&
              guest.status === 'Hadir'
          ).length

          return (
            <div className="report-row" key={cat}>
              <div>
                <CategoryBadge category={cat} />
                <span>{checked} dari {total} hadir</span>
              </div>

              <div className="report-progress">
                <i
                  style={{
                    width: `${total ? checked / total * 100 : 0}%`
                  }}
                />
              </div>

              <strong>
                {total
                  ? Math.round(checked / total * 100)
                  : 0}%
              </strong>
            </div>
          )
        })}
      </section>

      <section className="panel report-panel">
        <div className="panel-heading">
          <div>
            <h3>Ekspor Laporan</h3>
            <p>
              Unduh data kehadiran untuk acara {eventName}.
            </p>
          </div>
        </div>

        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center'
        }}>
          <select
            className="form-input"
            value={reportFilter}
            onChange={event =>
              setReportFilter(
                event.target.value as typeof reportFilter
              )
            }
            style={{
              maxWidth: '240px',
              minWidth: '190px'
            }}
          >
            <option value="all">Semua Tamu</option>
            <option value="present">Hanya Hadir</option>
            <option value="absent">Hanya Belum Hadir</option>
          </select>

          <button
            className="btn-secondary"
            onClick={exportExcel}
            disabled={filteredGuests.length === 0}
          >
            <Download size={16} />
            Unduh Excel
          </button>

          <button
            className="btn-primary"
            onClick={exportPDF}
            disabled={filteredGuests.length === 0}
          >
            <Download size={16} />
            Unduh PDF
          </button>
        </div>

        <p style={{
          marginTop: '14px',
          fontSize: '13px',
          color: 'var(--text-muted, #777)'
        }}>
          {filterLabels[reportFilter]}: {filteredGuests.length} data tamu.
        </p>
      </section>
    </>
  )
}

function SettingsPage() {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>Pengaturan Aplikasi</h3>
          <p>Informasi dan pengaturan EventCheckRijan.</p>
        </div>
      </div>

      <div className="settings-content">
        <div className="report-row">
          <div>
            <strong>Nama aplikasi</strong>
            <p>EventCheckRijan</p>
          </div>
        </div>

        <div className="report-row">
          <div>
            <strong>Versi aplikasi</strong>
            <p>0.1.0</p>
          </div>
        </div>

        <div className="report-row">
          <div>
            <strong>Database</strong>
            <p>Supabase</p>
          </div>
        </div>
      </div>
    </section>
  )
}
export default App
function PublicInvitation({ guest, eventName }: { guest: Guest; eventName: string }) {
  const invitationUrl = `${window.location.origin}/undangan/${guest.inviteToken}`
  return <main className="public-invite-page">
    <section className="public-invite-card">
      <div className="public-invite-brand"><CalendarDays size={20}/> EventCheckRijan</div>
      <span className="public-invite-eyebrow">UNDANGAN RESMI</span>
      <h1>{eventName}</h1>
      <p className="public-invite-subtitle">Dengan hormat, kami mengundang:</p>
      <h2>{guest.name}</h2>
      <div className="public-invite-meta"><span>{guest.category}</span><span>Kode: {guest.invitationCode}</span></div>
      <div className="public-invite-qr"><QRCodeSVG value={invitationUrl} size={210} level="H" includeMargin /></div>
      <strong className="public-invite-status">{guest.status === 'Hadir' ? 'Check-in telah tercatat' : 'Tunjukkan QR ini kepada petugas saat tiba'}</strong>
      <p className="public-invite-note">QR ini merupakan identitas undangan pribadi. Simpan link ini dan jangan bagikan kepada orang lain.</p>
    </section>
  </main>
}
