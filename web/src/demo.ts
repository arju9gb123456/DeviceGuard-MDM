// Sample data so the panel can be tried without a server. Changes disappear on reload.
import type { Alert, Audit, Backend, Command, Device, Employee, Loc, Policy, Profile, Query, Settings, Zone, DeviceEvent } from './api'
const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString()
const uid = () => crypto.randomUUID()
const employees: Employee[] = ['Ravi Verma|Field Sales', 'Sana Khan|Field Sales', 'Imran Ali|Delivery', 'Neha Joshi|Accounts', 'Karan Mehta|Delivery', 'Pooja Sahu|Store']
  .map((s, i) => ({ id: 'e' + i, code: 'E0' + (i + 1), name: s.split('|')[0], department: s.split('|')[1], phone: null, active: true }))
const zones: Zone[] = [{ id: 'z1', name: 'Office', lat: 23.2599, lng: 77.4126, radius_m: 800, lock_on_exit: false }]
const base = { keep_wifi_on: false, blocked_sites: [] as string[], block_installs: false, block_unknown_sources: true, block_factory_reset: false, block_usb_transfer: false, block_date_time: false, force_location: true }
const policies: Policy[] = [
  { id: 'p1', name: 'Standard', is_default: true, version: 4, app_mode: 'blocklist', packages: ['com.google.android.youtube', 'com.dts.freefireth'], lock_wifi: false, password_complexity: 'low', max_lock_seconds: 300, ...base },
  { id: 'p2', name: 'Delivery strict', is_default: false, version: 2, app_mode: 'allowlist', packages: ['com.whatsapp', 'com.google.android.apps.maps', 'com.android.chrome'], lock_wifi: true, password_complexity: 'medium', max_lock_seconds: 120, ...base, block_installs: true },
]
const settings: Settings = { report_minutes: 15, offline_minutes: 45, low_battery: 20, location_enabled: true, work_hours_only: true, work_start: '09:00:00', work_end: '18:00:00', work_days: [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata', retention_days: 90, wifi_failsafe_hours: 24, google_maps_key: null, contact_phone: '6260000000' }
type Raw = Partial<Device> & { id: string; name: string; own_policy: string | null }
const seen = [1, 3, 2, 190, 6, 4, null, 1], batt = [82, 14, 67, 41, 93, 55, null, 38]
const spots = [[23.2599, 77.4126], [23.2332, 77.4343], [23.2156, 77.4602], [23.2815, 77.3379], [23.2470, 77.4010], [23.1990, 77.4400], [0, 0], [23.2700, 77.4500]]
const devices: Raw[] = seen.map((s, i) => {
  const active = s !== null
  return {
    id: 'd' + i, name: 'Tab ' + String(i + 1).padStart(2, '0'), asset_tag: 'DG-' + (101 + i), serial: null, notes: null, manufacturer: active ? 'samsung' : null, model: active ? 'SM-X400' : null, android_version: active ? '16' : null,
    employee_id: i < 6 ? 'e' + i : null, own_policy: i === 2 || i === 4 ? 'p2' : null, enrollment_state: active ? 'active' : 'pending', enrolled_at: active ? ago(9000 + i * 800) : null, last_seen_at: active ? ago(s) : null,
    battery: batt[i], charging: i === 4, network: active ? 'wifi' : null, free_storage_mb: active ? 61000 + i * 2100 : null, app_version: active ? '1.0.1' : null, is_device_owner: active && i !== 7,
    location_permission: active ? i !== 5 : null, location_enabled: active ? true : null, policy_version: active ? (i === 2 || i === 4 ? 2 : 4) : null, policy_state: !active ? 'unknown' : i === 7 ? 'not_device_owner' : i === 4 ? 'failed' : 'applied',
    policy_errors: i === 4 ? ['Screen lock: the user still has to set a stronger screen lock'] : [], signed_in_name: i < 3 ? employees[i].name : null, signed_in_at: null,
    lat: active ? spots[i][0] : null, lng: active ? spots[i][1] : null, accuracy: 14, blocked_apps: [], allowed_apps: [], zone_id: i === 0 || i === 3 ? 'z1' : null, live: false, lost_since: null, lost_message: null, lost_phone: null, location_at: active ? ago(s + (i === 5 ? 1500 : 5)) : null,
  }
})
const alerts: Alert[] = [
  { id: 5, device_id: 'd3', type: 'left_area', message: 'Left "Office", about 11.4 km from its centre', created_at: ago(150), resolved_at: null }, { id: 4, device_id: 'd3', type: 'offline', message: 'No report for more than 3 hours', created_at: ago(145), resolved_at: null }, { id: 3, device_id: 'd1', type: 'low_battery', message: 'Battery 14% and not charging', created_at: ago(22), resolved_at: null },
  { id: 2, device_id: 'd4', type: 'policy_failed', message: 'Some policy rules could not be applied', created_at: ago(60), resolved_at: null }, { id: 1, device_id: 'd5', type: 'location_off', message: 'Location permission or GPS is off', created_at: ago(1500), resolved_at: null },
]
const commands: Command[] = [
  { id: 'c1', device_id: 'd0', type: 'message', payload: { text: 'Please submit today’s report by 5 pm.' }, status: 'applied', result: 'Done', created_at: ago(80), finished_at: ago(79) },
  { id: 'c2', device_id: 'd3', type: 'lock', payload: {}, status: 'pending', result: null, created_at: ago(30), finished_at: null },
]
const audit: Audit[] = [
  { id: 3, actor: 'you@demo', action: 'command.lock', device_id: 'd3', details: {}, created_at: ago(30) }, { id: 2, actor: 'device', action: 'policy.applied', device_id: 'd0', details: { version: 4 }, created_at: ago(70) },
  { id: 1, actor: 'you@demo', action: 'device_policies.update', device_id: null, details: { name: 'Standard', packages: { to: policies[0].packages } }, created_at: ago(75) },
]
const locations: Loc[] = devices.filter(d => d.lat).flatMap((d, i) => Array.from({ length: 24 }, (_, n) => ({ id: i * 100 + n, device_id: d.id, lat: d.lat! + Math.sin(n / 3 + i) * 0.0011 * n, lng: d.lng! - n * 0.0013 + Math.cos(n) * 0.0007, accuracy: 9 + (n % 5) * 4, recorded_at: ago(5 + n * 15) })))
const apps = ['com.google.android.youtube|YouTube', 'com.dts.freefireth|Free Fire', 'com.whatsapp|WhatsApp', 'com.android.chrome|Chrome', 'com.google.android.apps.maps|Maps', 'com.instagram.android|Instagram', 'com.google.android.gm|Gmail', 'com.sec.android.app.camera|Camera'].map(s => ({ p: s.split('|')[0], n: s.split('|')[1] }))
const profiles: Profile[] = [{ id: 'me', email: 'you@demo', full_name: 'Demo admin', role: 'super_admin' }, { id: 'u2', email: 'manager@demo', full_name: 'Store manager', role: 'viewer' }]
const deviceEvents: DeviceEvent[] = devices.filter(d => d.model).flatMap((d, i) => ([['boot', '', 420], ['net_on', '', 419], ['charge_on', '', 300], ['charge_off', '', 200], ['app_added', 'Instagram', 95], ['net_off', '', 50], ['net_on', '', 47]] as [string, string, number][]).map(([type, detail, m], n) => ({ id: i * 10 + n, device_id: d.id, type, detail, at: ago(m) })))
let pin = false, push: { topic: string; types: string[] } | null = null
const log = (action: string, device_id: string | null = null, details = {}) => audit.unshift({ id: audit.length + 1, actor: 'you@demo', action, device_id, details, created_at: ago(0) })
const view = (): Device[] => devices.map(d => {
  const p = policies.find(x => x.id === d.own_policy) ?? policies.find(x => x.is_default)!, e = employees.find(x => x.id === d.employee_id)
  return { ...d, policy_id: p.id, uses_default_policy: !d.own_policy, policy_name: p.name, policy_target_version: p.version, employee_name: e?.name ?? null, employee_code: e?.code ?? null, department: e?.department ?? null,
    online: d.enrollment_state === 'active' && !!d.last_seen_at && Date.now() - +new Date(d.last_seen_at) < settings.offline_minutes * 60000, live_now: !!d.live || !!d.lost_since || alerts.some(a => a.device_id === d.id && a.type === 'left_area' && !a.resolved_at), open_alerts: alerts.filter(a => a.device_id === d.id && !a.resolved_at).length } as Device
})
const tables: Record<string, () => unknown[]> = {
  device_overview: view, employees: () => employees, device_policies: () => policies, device_commands: () => commands, alerts: () => alerts, audit_logs: () => audit, device_locations: () => locations,
  settings: () => [settings], zones: () => zones, device_events: () => deviceEvents, profiles: () => profiles, device_apps: () => devices.filter(d => d.model).map(d => ({ device_id: d.id, apps })),
}
const raw = (t: string) => (t === 'devices' ? devices : tables[t]()) as unknown as Record<string, unknown>[]
const fix = (t: string, r: object) => { const o = { ...r } as Record<string, unknown>; if (t === 'devices' && 'policy_id' in o) { o.own_policy = o.policy_id; delete o.policy_id } return o }
export const demo: Backend = {
  async list<T>(t: string, q: Query = {}) {
    let r = structuredClone(tables[t]()) as Record<string, any>[]
    for (const [k, v] of Object.entries(q.eq ?? {})) r = r.filter(x => x[k] === v)
    if (q.gte) r = r.filter(x => x[q.gte![0]] >= q.gte![1])
    if (q.lte) r = r.filter(x => x[q.lte![0]] <= q.lte![1])
    if (q.isNull) r = r.filter(x => x[q.isNull!] == null)
    if (q.order) r.sort((a, b) => (a[q.order!] > b[q.order!] ? 1 : -1) * (q.desc ? -1 : 1))
    return r.slice(0, q.limit ?? 5000) as T[]
  },
  async insert(t, row) {
    const id = uid()
    raw(t).push({ id, ...(t === 'devices' ? { enrollment_state: 'pending', is_device_owner: false, policy_state: 'unknown', policy_errors: [], own_policy: null, zone_id: null, blocked_apps: [], allowed_apps: [] } : t === 'device_policies' ? { version: 1, is_default: false } : {}), ...fix(t, row) })
    log(t + '.insert', t === 'devices' ? id : null, { name: (row as { name?: string }).name }); return id
  },
  async update(t, ids, patch) {
    for (const r of raw(t)) if (ids === true || ids.includes(r.id as string)) { Object.assign(r, fix(t, patch)); if (t === 'device_policies') r.version = (r.version as number) + 1; log(t + '.update', t === 'devices' ? (r.id as string) : null, { name: r.name }) }
  },
  async remove(t, id) { const a = raw(t); a.splice(a.findIndex(r => r.id === id), 1); log(t + '.delete') },
  async rpc<T>(name: string, a: any = {}) {
    let out: unknown
    if (name === 'issue_enrollment_code') { out = 'K7M2X-9QHTB'; log('device.enrollment_code', a.p_device) }
    else if (name === 'has_recovery_pin') out = pin
    else if (name === 'set_recovery_pin') { if (a.p_pin.length < 8) throw new Error('recovery_pin_min_8'); pin = true; log('recovery_pin.set') }
    else if (name === 'send_command') { const ok = devices.filter(d => a.p_devices.includes(d.id) && d.enrollment_state === 'active'); ok.forEach(d => { commands.unshift({ id: uid(), device_id: d.id, type: a.p_type, payload: a.p_payload ?? {}, status: 'pending', result: null, created_at: ago(0), finished_at: null }); log('command.' + a.p_type, d.id) }); out = ok.length }
    else if (name === 'get_push') { if (a.p_new_topic) push = { topic: 'deviceguard-demo1234', types: push?.types ?? ['left_area', 'offline', 'location_off'] }; out = push }
    else if (name === 'set_push_types') push!.types = a.p_types
    else if (name === 'set_lost') { const d = devices.find(x => x.id === a.p_device)!; if (a.p_on && !/^[+0-9 -]{6,20}$/.test(a.p_phone)) throw new Error('bad_phone'); Object.assign(d, { lost_since: a.p_on ? ago(0) : null, lost_message: a.p_message ?? null, lost_phone: a.p_phone ?? null }); log('devices.update', d.id, { name: d.name }) }
    else if (name === 'set_app_block') {
      const d = devices.find(x => x.id === a.p_device)!, p = policies.find(x => x.id === d.own_policy) ?? policies.find(x => x.is_default)!, by = (p.app_mode === 'allowlist') !== p.packages.includes(a.p_package)
      d.blocked_apps = d.blocked_apps!.filter(x => x !== a.p_package).concat(a.p_blocked && !by ? a.p_package : [])
      d.allowed_apps = d.allowed_apps!.filter(x => x !== a.p_package).concat(by && !a.p_blocked ? a.p_package : []); log('devices.update', d.id, { name: d.name })
    }
    else if (name === 'set_default_policy') policies.forEach(p => (p.is_default = p.id === a.p_policy))
    else if (name === 'resolve_alert_by_id') alerts.find(x => x.id === a.p_alert)!.resolved_at = ago(0)
    else if (name === 'revoke_device') devices.find(d => d.id === a.p_device)!.enrollment_state = 'revoked'
    else if (name === 'delete_device') devices.splice(devices.findIndex(d => d.id === a.p_device), 1)
    else if (name === 'set_user_role') { const u = profiles.find(p => p.id === a.p_user)!; const was = u.role; u.role = a.p_role; if (!profiles.some(p => p.role === 'super_admin')) { u.role = was; throw new Error('last_super_admin') } }
    else if (name === 'set_employee_pin' && !/^\d{6,12}$/.test(a.p_pin)) throw new Error('pin_must_be')
    return out as T
  },
  async session() { return 'me' }, async signIn() {}, async signOut() {},
}
