export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'email'
  | 'phone'
  | 'select'
  | 'radio'
  | 'checkbox'

export interface FormField {
  id: string
  label: string
  type: FormFieldType
  placeholder?: string
  required: boolean
  options?: string[]
  helperText?: string
  order: number
  enabled?: boolean
  isDefault?: boolean
}

export interface TableColumnPreference {
  key: string
  visible: boolean
  order: number
}

export interface TableConfig {
  columns?: TableColumnPreference[]
}

export const FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  text: 'Teks Singkat',
  textarea: 'Textarea (Paragraf)',
  number: 'Angka',
  email: 'Email',
  phone: 'No. WhatsApp / HP',
  select: 'Dropdown / Select',
  radio: 'Radio Button',
  checkbox: 'Checkbox',
}

export function createDefaultFormFields(): FormField[] {
  return [
    {
      id: 'nama_lengkap',
      label: 'Nama Lengkap',
      type: 'text',
      placeholder: 'Masukkan nama lengkap Anda',
      required: true,
      helperText: 'Nama akan ditampilkan pada bukti check-in.',
      order: 0,
      enabled: true,
      isDefault: true,
    },
    {
      id: 'instansi',
      label: 'Instansi / Kelas',
      type: 'text',
      placeholder: 'Contoh: Pondok Pesantren / Kelas XII IPA',
      required: false,
      helperText: '',
      order: 1,
      enabled: true,
      isDefault: true,
    },
    {
      id: 'no_whatsapp',
      label: 'No. WhatsApp',
      type: 'phone',
      placeholder: 'Contoh: 081234567890',
      required: false,
      helperText: 'Digunakan untuk konfirmasi atau informasi acara.',
      order: 2,
      enabled: true,
      isDefault: true,
    },
  ]
}

export function normalizeFormSchema(raw: unknown): FormField[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `field_${idx + 1}`,
      label: typeof item.label === 'string' ? item.label : `Field ${idx + 1}`,
      type: (typeof item.type === 'string' && item.type in FIELD_TYPE_LABELS
        ? item.type
        : 'text') as FormFieldType,
      placeholder: typeof item.placeholder === 'string' ? item.placeholder : '',
      required: Boolean(item.required),
      options: Array.isArray(item.options)
        ? item.options.filter((opt): opt is string => typeof opt === 'string')
        : [],
      helperText: typeof item.helperText === 'string' ? item.helperText : '',
      order: typeof item.order === 'number' ? item.order : idx,
      enabled: item.enabled === undefined ? true : Boolean(item.enabled),
      isDefault: Boolean(item.isDefault),
    }))
    .sort((a, b) => a.order - b.order)
}

export function normalizeTableConfig(raw: unknown): TableConfig {
  if (!raw || typeof raw !== 'object') return {}
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.columns)) return {}
  return {
    columns: obj.columns
      .filter((col): col is Record<string, unknown> => Boolean(col && typeof col === 'object'))
      .map((col, idx) => ({
        key: typeof col.key === 'string' ? col.key : '',
        visible: col.visible === undefined ? true : Boolean(col.visible),
        order: typeof col.order === 'number' ? col.order : idx,
      }))
      .filter(col => Boolean(col.key))
      .sort((a, b) => a.order - b.order),
  }
}

export function formatResponseValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak'
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  return String(value)
}
