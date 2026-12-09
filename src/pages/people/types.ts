/** Record types, in the order the pills and the drop-down show them (mirrors a check in the database). */
export const RECORD_TYPES = [
  { id: 'staff', name: 'Staff' },
  { id: 'farmer', name: 'Farmer' },
  { id: 'landowner', name: 'Landowner' },
  { id: 'contractor', name: 'Contractor' },
  { id: 'partner', name: 'Partner' },
] as const

export type RecordType = (typeof RECORD_TYPES)[number]['id']

export const recordTypeName = (id: string) => RECORD_TYPES.find((t) => t.id === id)?.name ?? id

/** A row of public.people. */
export type Person = {
  id: string
  record_type: RecordType
  name: string
  title: string | null
  organization: string | null
  /** Work email (note emails go here first). */
  email: string | null
  personal_email: string | null
  /** Mobile phone. */
  phone: string | null
  other_phone: string | null
  street: string | null
  city: string | null
  state: string | null
  zip: string | null
  w9_drive_file_id: string | null
  w9_file_name: string | null
  /** Contractors only: the contracting company they work for (public.contractors). */
  contractor_id: string | null
  /** Photo: object path in the people-photos bucket (uploaded separately from Save). */
  photo_path: string | null
  /** Ticked when the person has died. No emails go to them. */
  deceased: boolean
  /** Ticked when the person asked not to be contacted. No emails go to them. */
  no_communication: boolean
  created_at: string
  updated_at: string
}

/** The columns the panel's Save writes (everything but id, timestamps and the photo, which saves on upload). */
export type PersonDraft = Omit<Person, 'id' | 'created_at' | 'updated_at' | 'photo_path'>

export const PERSON_COLUMNS =
  'id, record_type, name, title, organization, email, personal_email, phone, other_phone, street, city, state, zip, w9_drive_file_id, w9_file_name, contractor_id, photo_path, deceased, no_communication, created_at, updated_at'

export const emptyPerson = (record_type: RecordType = 'landowner'): PersonDraft => ({
  record_type,
  name: '',
  title: null,
  organization: null,
  email: null,
  personal_email: null,
  phone: null,
  other_phone: null,
  street: null,
  city: null,
  state: null,
  zip: null,
  w9_drive_file_id: null,
  w9_file_name: null,
  contractor_id: null,
  deceased: false,
  no_communication: false,
})

/** People who get no emails: deceased, or asked not to be contacted. */
export const doNotContact = (p: { deceased?: boolean | null; no_communication?: boolean | null }) =>
  !!p.deceased || !!p.no_communication

/** A contractor person who isn't matched to a contracting company yet. */
export const unmatchedContractor = (p: { record_type: string; contractor_id: string | null }) =>
  p.record_type === 'contractor' && !p.contractor_id

/** A contracting company, as the People pages need it. */
export type Company = { id: string; name: string }

/** Staff are paid through payroll, so a W-9 doesn't apply to them. */
export const needsW9 = (p: { record_type: string }) => p.record_type !== 'staff' && p.record_type !== 'partner'

/** "City, ST 12345" from the parts that are filled in. */
export function cityLine(p: { city: string | null; state: string | null; zip: string | null }) {
  const st = [p.state, p.zip].filter(Boolean).join(' ')
  return [p.city, st].filter(Boolean).join(', ')
}

/** Where a note email goes: the work email, else the personal one. */
export const noteEmail = (p: { email?: string | null; personal_email?: string | null }) =>
  p.email || p.personal_email || null
