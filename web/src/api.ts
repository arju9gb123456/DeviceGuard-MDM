import { createClient } from '@supabase/supabase-js'
import { demo } from './demo'

export type Role = 'pending' | 'viewer' | 'admin' | 'super_admin'
export type Profile = { id: string; email: string; full_name: string; role: Role }
export type Device = {
  id: string; name: string; asset_tag: string | null; serial: string | null; notes: string | null; manufacturer: string | null; model: string | null
  android_version: string | null; employee_id: string | null; employee_name: string | null; employee_code: string | null; department: string | null
  policy_id: string | null; uses_default_policy: boolean; policy_name: string | null; policy_target_version: number | null
  enrollment_state: 'pending' | 'active' | 'revoked'; enrolled_at: string | null; last_seen_at: string | null; battery: number | null; charging: boolean | null
  network: string | null; free_storage_mb: number | null; app_version: string | null; is_device_owner: boolean; wifi_mac: string | null; wifi_mac_used: string | null; location_permission: boolean | null
  location_enabled: boolean | null; policy_version: number | null; policy_state: string | null; policy_errors: string[] | null
  signed_in_name: string | null; signed_in_at: string | null; lat: number | null; lng: number | null; accuracy: number | null; location_at: string | null
  online: boolean; open_alerts: number; blocked_apps: string[]; allowed_apps: string[]; zone_id: string | null; live: boolean; live_now: boolean; urgent: boolean; lost_since: string | null; lost_message: string | null; lost_phone: string | null
  /** Everyone who may use the tablet. employee_name is who has it now. */
  staff: string[]
}
export type Employee = { id: string; code: string; name: string; phone: string | null; department: string | null; active: boolean }
export type Policy = {
  id: string; name: string; is_default: boolean; version: number; app_mode: 'blocklist' | 'allowlist'; packages: string[]; blocked_sites: string[]; lock_wifi: boolean; keep_wifi_on: boolean
  block_installs: boolean; block_unknown_sources: boolean; block_factory_reset: boolean; block_power_off: boolean; block_usb_transfer: boolean; block_date_time: boolean
  force_location: boolean; password_complexity: 'none' | 'low' | 'medium' | 'high'; max_lock_seconds: number
}
export type Command = { id: string; device_id: string; type: string; payload: { text?: string }; status: string; result: string | null; created_at: string; finished_at: string | null }
export type Alert = { id: number; device_id: string; type: string; message: string; created_at: string; resolved_at: string | null }
export type Audit = { id: number; actor: string; action: string; device_id: string | null; details: Record<string, unknown>; created_at: string }
export type Loc = { id: number; device_id: string; lat: number; lng: number; accuracy: number | null; recorded_at: string }
export type Settings = {
  report_minutes: number; offline_minutes: number; low_battery: number; location_enabled: boolean; work_hours_only: boolean; work_start: string; work_end: string
  work_days: number[]; timezone: string; retention_days: number; wifi_failsafe_hours: number; auto_update: boolean; always_live: boolean; handover_daily: boolean; handover_by: string; google_maps_key: string | null; contact_phone: string | null
}
export type Zone = { id: string; name: string; lat: number; lng: number; radius_m: number; lock_on_exit: boolean }
export type DeviceEvent = { id: number; device_id: string; type: string; detail: string; at: string }
export type Handover = { id: string; no: number; device_id: string | null; tablet: string; from_name: string; from_code: string; from_phone: string; to_name: string; to_code: string; to_phone: string; condition: 'good' | 'marks' | 'damaged'; accessories: string[]; battery: number | null; remarks: string; photos: string[]; status: string; created_at: string; from_employee: string | null; to_employee: string | null; holder_id: string | null; holder_name: string | null; spots: { lat: number; lng: number; acc: number; at: string }[] | null; place: string | null; accepted_at: string | null }
export type Staff = { device_id: string; employee_id: string }
export type HandoverToday = { device_id: string; tablet: string; employee_id: string | null; employee: string | null; employee_code: string | null; phone: string | null; staff: string[]; no: number | null; done_at: string | null; from_name: string | null; to_name: string | null; expected: boolean }
export type HandoverMiss = { day: string; device_id: string; employee_id: string | null }
export type Query = { eq?: Record<string, unknown>; gte?: [string, string]; lte?: [string, string]; isNull?: string; order?: string; desc?: boolean; limit?: number }
export interface Backend {
  list<T>(table: string, q?: Query): Promise<T[]>
  insert(table: string, row: object): Promise<string>
  update(table: string, ids: string[] | true, patch: object): Promise<void>
  remove(table: string, id: string): Promise<void>
  rpc<T = void>(name: string, args?: object): Promise<T>
  /** Links to private handover photos, valid for one hour */
  photos(paths: string[]): Promise<Record<string, string>>
  removePhotos(paths: string[]): Promise<void>
  session(): Promise<string | null>
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined
// "?demo" opens the client demo: sample tablets only, for this browser tab. The real server is never contacted.
if (new URLSearchParams(location.search).has('demo')) sessionStorage.setItem('dg_demo', '1')
export const clientDemo = sessionStorage.getItem('dg_demo') === '1'
export const isDemo = clientDemo || !url || !key
export const demoLink = import.meta.env.BASE_URL + '?demo'
export const leaveDemo = () => { sessionStorage.removeItem('dg_demo'); location.assign(import.meta.env.BASE_URL) }

const messages: [string, string][] = [
  ['not_allowed', 'Your role does not allow this.'], ['row-level security', 'Your role does not allow this.'],
  ['last_super_admin', 'At least one super admin must remain.'], ['revoke_first', 'Remove the tablet from management first, then delete it.'],
  ['pin_must_be', 'PIN must be 6 to 12 digits.'], ['recovery_pin_min_8', 'Recovery PIN needs at least 8 characters.'],
  ['work_end_must', 'Work end time must be after the start time.'], ['bad_phone', 'Enter a phone number with 6 to 20 digits.'], ['contact_phone', 'Enter a phone number with 6 to 20 digits.'], ['google_maps_key', 'That does not look like a Google Maps API key.'], ['time zone', 'That time zone name is not valid.'],
  ['duplicate key', 'That name, code or tag is already in use.'], ['employees_code_check', 'Employee code can use only A-Z, 0-9 and "-", at least 2 characters.'],
  ['Invalid login', 'Wrong email or password.'], ['Failed to fetch', 'Could not reach the server. Check your internet connection.'],
  ['violates check', 'One of the values is outside its allowed range.'],
]
export const explain = (e: unknown) => {
  const m = String((e as Error)?.message ?? e)
  return messages.find(([k]) => m.includes(k))?.[1] ?? m
}

function supabaseBackend(): Backend {
  const sb = createClient(url!, key!)
  const must = <T,>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data }
  return {
    async list<T>(table: string, q: Query = {}) {
      const want = q.limit ?? 5000, out: T[] = []
      while (out.length < want) { // Supabase returns at most 1000 rows per request
        const size = Math.min(1000, want - out.length)
        let r = sb.from(table).select('*')
        for (const [k, v] of Object.entries(q.eq ?? {})) r = r.eq(k, v as string)
        if (q.gte) r = r.gte(...q.gte)
        if (q.lte) r = r.lte(...q.lte)
        if (q.isNull) r = r.is(q.isNull, null)
        if (q.order) r = r.order(q.order, { ascending: !q.desc })
        const rows = must(await r.range(out.length, out.length + size - 1)) as T[]
        out.push(...rows)
        if (rows.length < size) break
      }
      return out
    },
    async insert(table, row) { return (must(await sb.from(table).insert(row).select('id').single()) as { id: string }).id },
    async update(table, ids, patch) {
      const r = ids === true ? await sb.from(table).update(patch).eq('id', true).select('id') : await sb.from(table).update(patch).in('id', ids).select('id')
      if (!must(r)?.length) throw new Error('not_allowed') // RLS hides rows instead of failing
    },
    async remove(table, id) { if (!must(await sb.from(table).delete().eq('id', id).select('id'))?.length) throw new Error('not_allowed') },
    async rpc<T>(name: string, args = {}) { return must(await sb.rpc(name, args)) as T },
    async photos(paths) { if (!paths.length) return {}; const r = must(await sb.storage.from('handovers').createSignedUrls(paths, 3600)) ?? []; return Object.fromEntries(r.filter(x => x.signedUrl).map(x => [x.path!, x.signedUrl!])) },
    async removePhotos(paths) { if (paths.length) must(await sb.storage.from('handovers').remove(paths)) },
    async session() { return (await sb.auth.getSession()).data.session?.user.id ?? null },
    async signIn(email, password) { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error },
    async signOut() { await sb.auth.signOut() },
  }
}
/** The app version published with this panel, or null when there is none. */
export const latestApp: Promise<{ code: number; name: string } | null> = isDemo ? Promise.resolve({ code: 121, name: '1.0.121' }) : fetch(import.meta.env.BASE_URL + 'app/version.json').then(r => r.ok ? r.json() : null).catch(() => null)
export const isOlder = (v: string | null, code?: number) => !!v && !!code && +v.split('.').pop()! < code
export const db: Backend = isDemo ? demo : supabaseBackend()
