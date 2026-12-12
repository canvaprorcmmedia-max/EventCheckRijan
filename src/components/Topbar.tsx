import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell, Menu, ChevronDown, Search, X, Check, QrCode,
  UserCheck, Settings, LogOut, ShieldCheck, Mail, CalendarDays, ArrowUpRight,
  Camera, Trash2
} from 'lucide-react'
import type { Page } from './Sidebar'
import type { Guest } from '../types'

const titles: Record<Page, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Pantau aktivitas dan kehadiran tamu acara Anda.'
  },
  checkin: {
    title: 'Check-in Tamu',
    subtitle: 'Verifikasi undangan dan catat kehadiran tamu.'
  },
  guests: {
    title: 'Data Tamu',
    subtitle: 'Kelola seluruh daftar undangan dan tamu acara.'
  },
  reports: {
    title: 'Laporan Kehadiran',
    subtitle: 'Ringkasan dan rekapitulasi kehadiran event.'
  },
  events: {
    title: 'Manajemen Event',
    subtitle: 'Kelola acara dan kategori tamu Anda.'
  },
  staff: {
    title: 'Kelola Petugas',
    subtitle: 'Buat akun petugas dan atur penugasan acara.'
  },
  settings: {
    title: 'Pengaturan',
    subtitle: 'Atur preferensi dan akses aplikasi.'
  },
}

export type AdminAccountInfo = {
  id: string
  fullName: string
  email: string
  role: string
  isActive: boolean
  avatarUrl?: string | null
}

interface TopbarProps {
  page: Page
  onMenuClick: () => void
  guests: Guest[]
  recent: Guest[]
  activeEventName?: string
  adminProfile: AdminAccountInfo | null
  onNavigate: (page: Page) => void
  onQuickSearchGuests: (query: string) => void
  onCheckin: (id: string) => void
  onInvite: (guest: Guest) => void
  onUploadAvatar: (file: File) => Promise<void>
  onRemoveAvatar: () => Promise<void>
  onLogout: () => void
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'AR'
  return parts.slice(0, 2).map(part => part[0]).join('').toUpperCase()
}

export default function Topbar({
  page,
  onMenuClick,
  guests,
  recent,
  activeEventName,
  adminProfile,
  onNavigate,
  onQuickSearchGuests,
  onCheckin,
  onInvite,
  onUploadAvatar,
  onRemoveAvatar,
  onLogout
}: TopbarProps) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [openMenu, setOpenMenu] = useState<'notifications' | 'profile' | null>(null)
  const [lastSeenCount, setLastSeenCount] = useState(0)
  const [bellAnimating, setBellAnimating] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const [avatarLoadError, setAvatarLoadError] = useState(false)

  const actionsRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setAvatarLoadError(false)
  }, [adminProfile?.avatarUrl])

  const hasAvatar = Boolean(adminProfile?.avatarUrl && !avatarLoadError)

  async function handleAvatarChange(file: File | undefined) {
    if (!file) return
    setAvatarBusy(true)
    setAvatarError('')
    try {
      await onUploadAvatar(file)
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Gagal mengunggah foto profil.')
    } finally {
      setAvatarBusy(false)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
    }
  }

  async function handleAvatarDelete() {
    setAvatarBusy(true)
    setAvatarError('')
    try {
      await onRemoveAvatar()
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Gagal menghapus foto profil.')
    } finally {
      setAvatarBusy(false)
    }
  }

  const presentCount = useMemo(() => guests.filter(g => g.status === 'Hadir').length, [guests])
  const unreadCount = Math.max(0, presentCount - lastSeenCount)

  const searchResults = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return guests.slice(0, 6)
    return guests
      .filter(g =>
        `${g.name} ${g.invitationCode} ${g.institution} ${g.category}`
          .toLowerCase()
          .includes(trimmed)
      )
      .slice(0, 8)
  }, [guests, query])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpenMenu(null)
        setSearchOpen(true)
      } else if (event.key === 'Escape') {
        setSearchOpen(false)
        setOpenMenu(null)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40)
    }
  }, [searchOpen])

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (actionsRef.current && !actionsRef.current.contains(event.target as Node)) {
        setOpenMenu(null)
      }
    }

    if (openMenu) {
      document.addEventListener('mousedown', handleOutsideClick)
      return () => document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [openMenu])

  const displayName = adminProfile?.fullName || 'Admin Rijan'
  const displayEmail = adminProfile?.email || 'Memuat email akun...'
  const displayRole = adminProfile?.role === 'admin' ? 'Admin Utama' : 'Administrator'

  return (
    <>
      <header className="topbar">
        <button className="icon-button mobile-menu" onClick={onMenuClick} aria-label="Buka menu">
          <Menu size={21} />
        </button>

        <div className="page-heading">
          <h1>{titles[page].title}</h1>
          <p>{titles[page].subtitle}</p>
        </div>

        <div className="topbar-actions" ref={actionsRef}>
          <button
            type="button"
            className="top-search"
            aria-label="Cari tamu atau kode undangan"
            onClick={() => {
              setOpenMenu(null)
              setSearchOpen(true)
            }}
          >
            <Search size={17} />
            <span>Cari tamu / kode...</span>
            <kbd>Ctrl K</kbd>
          </button>

          <div className="topbar-popover-anchor">
            <button
              type="button"
              className={`notification-button ${openMenu === 'notifications' ? 'is-active' : ''} ${bellAnimating ? 'bell-ringing' : ''}`}
              aria-label="Notifikasi"
              aria-expanded={openMenu === 'notifications'}
              onClick={() => {
                setSearchOpen(false)
                setBellAnimating(false)
                window.requestAnimationFrame(() => setBellAnimating(true))
                window.setTimeout(() => setBellAnimating(false), 620)
                setOpenMenu(prev => prev === 'notifications' ? null : 'notifications')
              }}
            >
              <Bell size={19} />
              {unreadCount > 0 && <i />}
            </button>

            {openMenu === 'notifications' && (
              <div className="topbar-popover notification-popover" role="dialog" aria-label="Notifikasi kehadiran">
                <div className="topbar-popover-head">
                  <div>
                    <strong>Notifikasi Kehadiran</strong>
                    <small>{activeEventName || 'Belum ada event aktif'}</small>
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="action-pill action-pill--soft"
                      onClick={() => setLastSeenCount(presentCount)}
                    >
                      Tandai dibaca
                    </button>
                  )}
                </div>

                <div className="notif-summary-strip">
                  <span><UserCheck size={14} /> {presentCount} tamu sudah hadir</span>
                  <span>{Math.max(0, guests.length - presentCount)} belum hadir</span>
                </div>

                <div className="notif-list">
                  {recent.length === 0 ? (
                    <div className="notif-empty">Belum ada aktivitas check-in pada event ini.</div>
                  ) : (
                    recent.map(guest => (
                      <div className="notif-item" key={guest.id}>
                        <div className="notif-item-dot" />
                        <div className="notif-item-copy">
                          <strong>{guest.name}</strong>
                          <span>{guest.category} · {guest.invitationCode}</span>
                          <small>
                            {guest.checkedInAt
                              ? new Date(guest.checkedInAt).toLocaleString('id-ID', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                              : 'Baru saja hadir'}
                          </small>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="topbar-popover-foot">
                  <button
                    type="button"
                    className="action-pill action-pill--primary full-width"
                    onClick={() => {
                      setOpenMenu(null)
                      onNavigate('guests')
                    }}
                  >
                    Lihat semua di Data Tamu <ArrowUpRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="topbar-divider" />

          <div className="topbar-popover-anchor">
            <button
              type="button"
              className={`profile-button ${openMenu === 'profile' ? 'is-active' : ''}`}
              aria-label="Menu akun admin"
              aria-expanded={openMenu === 'profile'}
              onClick={() => {
                setSearchOpen(false)
                setAvatarError('')
                setOpenMenu(prev => prev === 'profile' ? null : 'profile')
              }}
            >
              <div className={`profile-avatar ${hasAvatar ? 'profile-avatar--photo' : ''}`}>
                {hasAvatar ? (
                  <img
                    src={adminProfile?.avatarUrl || ''}
                    alt={`Foto profil ${displayName}`}
                    onError={() => setAvatarLoadError(true)}
                  />
                ) : (
                  getInitials(displayName)
                )}
              </div>
              <div className="profile-copy">
                <strong>{displayName}</strong>
                <small>{displayRole}</small>
              </div>
              <ChevronDown size={15} />
            </button>

            {openMenu === 'profile' && (
              <div className="topbar-popover profile-popover" role="dialog" aria-label="Detail akun admin">
                <div className="profile-popover-header">
                  <div className="profile-avatar-editable">
                    <div className={`profile-avatar profile-avatar--lg ${hasAvatar ? 'profile-avatar--photo' : ''}`}>
                      {hasAvatar ? (
                        <img
                          src={adminProfile?.avatarUrl || ''}
                          alt={`Foto profil ${displayName}`}
                          onError={() => setAvatarLoadError(true)}
                        />
                      ) : (
                        getInitials(displayName)
                      )}
                    </div>
                    <button
                      type="button"
                      className="profile-avatar-camera-btn"
                      onClick={() => avatarInputRef.current?.click()}
                      disabled={avatarBusy}
                      aria-label="Ganti foto profil"
                      title="Ganti foto profil"
                    >
                      <Camera size={12} />
                    </button>
                  </div>
                  <div className="profile-popover-identity">
                    <strong>{displayName}</strong>
                    <span className="profile-role-badge">
                      <ShieldCheck size={12} /> {displayRole}
                    </span>
                  </div>
                </div>

                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={event => void handleAvatarChange(event.target.files?.[0])}
                />

                <div className="profile-photo-controls">
                  <button
                    type="button"
                    className="action-pill action-pill--soft"
                    disabled={avatarBusy}
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    <Camera size={13} />
                    {avatarBusy ? 'Menyimpan...' : hasAvatar ? 'Ganti foto profil' : 'Tambah foto profil'}
                  </button>
                  {hasAvatar && (
                    <button
                      type="button"
                      className="action-pill action-pill--danger-outline"
                      disabled={avatarBusy}
                      onClick={() => void handleAvatarDelete()}
                      aria-label="Hapus foto profil"
                    >
                      <Trash2 size={13} /> Hapus
                    </button>
                  )}
                </div>
                {avatarError && (
                  <div className="profile-photo-error" role="alert">{avatarError}</div>
                )}

                <div className="profile-info-list">
                  <div className="profile-info-row">
                    <Mail size={14} />
                    <div>
                      <small>Email akun</small>
                      <strong>{displayEmail}</strong>
                    </div>
                  </div>
                  <div className="profile-info-row">
                    <CalendarDays size={14} />
                    <div>
                      <small>Event aktif</small>
                      <strong>{activeEventName || 'Belum dipilih'}</strong>
                    </div>
                  </div>
                  <div className="profile-info-row">
                    <ShieldCheck size={14} />
                    <div>
                      <small>Status akses</small>
                      <strong className="profile-status-active">
                        {adminProfile?.isActive === false ? 'Nonaktif' : 'Aktif'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="profile-popover-actions">
                  <button
                    type="button"
                    className="action-pill action-pill--info"
                    onClick={() => {
                      setOpenMenu(null)
                      onNavigate('settings')
                    }}
                  >
                    <Settings size={14} /> Pengaturan
                  </button>
                  <button
                    type="button"
                    className="action-pill action-pill--danger"
                    onClick={() => {
                      setOpenMenu(null)
                      onLogout()
                    }}
                  >
                    <LogOut size={14} /> Keluar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {searchOpen && (
        <div className="modal-backdrop" onClick={() => setSearchOpen(false)}>
          <div className="modal quick-search-modal" onClick={event => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2>Pencarian Cepat Tamu</h2>
                <p>Cari berdasarkan nama, kode undangan, kategori, atau instansi.</p>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSearchOpen(false)}
                aria-label="Tutup pencarian"
              >
                <X size={19} />
              </button>
            </div>

            <div className="large-search quick-search-input">
              <Search size={19} />
              <input
                ref={searchInputRef}
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Ketik nama tamu, kode undangan, atau kategori..."
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Bersihkan pencarian">
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="quick-search-list">
              {searchResults.length === 0 ? (
                <div className="notif-empty">Tidak ada tamu yang cocok dengan "{query}".</div>
              ) : (
                searchResults.map(guest => (
                  <div className="quick-search-item" key={guest.id}>
                    <div className="quick-search-copy">
                      <strong>{guest.name}</strong>
                      <span>
                        {guest.invitationCode} · {guest.category}
                        {guest.institution ? ` · ${guest.institution}` : ''}
                      </span>
                    </div>
                    <div className="quick-search-actions">
                      <button
                        type="button"
                        className="action-pill action-pill--info"
                        onClick={() => {
                          setSearchOpen(false)
                          onInvite(guest)
                        }}
                      >
                        <QrCode size={13} /> Undangan
                      </button>
                      {guest.status === 'Hadir' ? (
                        <span className="action-pill action-pill--present">
                          <Check size={13} /> Hadir
                        </span>
                      ) : (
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

            <div className="quick-search-foot">
              <button
                type="button"
                className="action-pill action-pill--soft"
                onClick={() => {
                  onQuickSearchGuests(query)
                  setSearchOpen(false)
                }}
              >
                Buka hasil di Data Tamu <ArrowUpRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
