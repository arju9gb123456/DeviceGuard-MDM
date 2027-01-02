// Sample data so the panel can be tried without a server. Changes disappear on reload.
import type { Handover, Alert, Audit, Backend, Command, Device, Employee, Loc, Policy, Profile, Query, Settings, Staff, Zone, DeviceEvent } from './api'
const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString()
// The module is always bundled; only a demo may run its clock
const isDemoRun = () => sessionStorage.getItem('dg_demo') === '1' || !import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_KEY
const uid = () => crypto.randomUUID()
const employees: Employee[] = ['Ravi Verma|Reception', 'Sana Khan|Reception', 'Imran Ali|Delivery', 'Neha Joshi|Accounts', 'Karan Mehta|Delivery', 'Pooja Sahu|Store', 'Aman Tiwari|Store', 'Divya Rao|Accounts', 'Faiz Ansari|Delivery', 'Meera Nair|Store']
  .map((s, i) => ({ id: 'e' + i, code: 'E' + String(i + 1).padStart(2, '0'), name: s.split('|')[0], department: s.split('|')[1], phone: null, active: true }))
const zones: Zone[] = [{ id: 'z1', name: 'Main office', lat: 23.2599, lng: 77.4126, radius_m: 700, lock_on_exit: false }, { id: 'z2', name: 'City branch', lat: 23.2332, lng: 77.4343, radius_m: 600, lock_on_exit: false }, { id: 'z3', name: 'Warehouse', lat: 23.2815, lng: 77.3779, radius_m: 800, lock_on_exit: true }]
const base = { block_power_off: false, keep_wifi_on: false, blocked_sites: [] as string[], block_installs: false, block_unknown_sources: true, block_factory_reset: false, block_usb_transfer: false, block_date_time: false, force_location: true }
const policies: Policy[] = [
  { id: 'p1', name: 'Standard', is_default: true, version: 4, app_mode: 'blocklist', packages: ['com.google.android.youtube', 'com.dts.freefireth'], lock_wifi: false, password_complexity: 'low', max_lock_seconds: 300, ...base },
  { id: 'p2', name: 'Delivery strict', is_default: false, version: 2, app_mode: 'allowlist', packages: ['com.whatsapp', 'com.google.android.apps.maps', 'com.android.chrome'], lock_wifi: true, password_complexity: 'medium', max_lock_seconds: 120, ...base, block_installs: true },
]
const settings: Settings = { report_minutes: 15, offline_minutes: 45, low_battery: 20, location_enabled: true, work_hours_only: false, work_start: '09:00:00', work_end: '18:00:00', work_days: [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata', retention_days: 90, wifi_failsafe_hours: 24, auto_update: true, always_live: false, handover_daily: true, handover_by: '20:00', google_maps_key: null, contact_phone: '0000000000' }
type Raw = Partial<Device> & { id: string; name: string; own_policy: string | null }
// Ten tablets in three areas: battery, area, offset from its centre, minutes since the last report
const rows: [number, string, number, number, number][] = [[82, 'z1', .0012, -.0010, 1], [64, 'z1', -.0021, .0014, 1], [38, 'z1', .0009, .0031, 0], [91, 'z1', -.0008, -.0026, 2], [73, 'z2', .0011, .0008, 0], [14, 'z2', -.0016, -.0012, 1], [57, 'z2', .0006, -.0024, 1], [96, 'z3', .0018, .0012, 2], [41, 'z3', .0152, .0217, 0], [22, 'z3', -.0011, -.0016, 190]]
const moving = ['d2', 'd4', 'd8']
const devices: Raw[] = rows.map(([battery, zone_id, y, x, s], i) => {
  const z = zones.find(q => q.id === zone_id)!
  return {
    id: 'd' + i, name: 'Tab ' + String(i + 1).padStart(2, '0'), asset_tag: 'DG-' + (101 + i), serial: null, notes: null, manufacturer: 'samsung', model: 'SM-X400', android_version: '16',
    employee_id: 'e' + i, own_policy: moving.includes('d' + i) ? 'p2' : null, enrollment_state: 'active', enrolled_at: ago(9000 + i * 800), last_seen_at: ago(s),
    battery, charging: i === 7, network: 'wifi', wifi_mac: `A4:75:B9:10:2C:${(16 + i * 7).toString(16).toUpperCase().padStart(2, '0')}`, wifi_mac_used: `A4:75:B9:10:2C:${(16 + i * 7).toString(16).toUpperCase().padStart(2, '0')}`, free_storage_mb: 61000 + i * 2100, app_version: i === 3 ? '1.0.120' : '1.0.121', is_device_owner: true,
    location_permission: true, location_enabled: true, policy_version: moving.includes('d' + i) ? 2 : 4, policy_state: 'applied', policy_errors: [], signed_in_name: i < 6 ? employees[i].name : null, signed_in_at: null,
    lat: z.lat + y, lng: z.lng + x, accuracy: 14, blocked_apps: [], allowed_apps: [], zone_id, live: i === 2, lost_since: null, lost_message: null, lost_phone: null, location_at: ago(s),
  }
})
const alerts: Alert[] = [
  { id: 3, device_id: 'd8', type: 'left_area', message: 'Left "Warehouse", about 2.8 km from its centre', created_at: ago(26), resolved_at: null }, { id: 2, device_id: 'd9', type: 'offline', message: 'No report for more than 3 hours', created_at: ago(145), resolved_at: null },
  { id: 1, device_id: 'd5', type: 'low_battery', message: 'Battery 14% and not charging', created_at: ago(22), resolved_at: null },
]
const commands: Command[] = [
  { id: 'c1', device_id: 'd0', type: 'message', payload: { text: 'Please submit today’s report by 5 pm.' }, status: 'applied', result: 'Done', created_at: ago(80), finished_at: ago(79) },
  { id: 'c2', device_id: 'd9', type: 'lock', payload: {}, status: 'pending', result: null, created_at: ago(30), finished_at: null },
]
const audit: Audit[] = [
  { id: 3, actor: 'you@demo', action: 'command.lock', device_id: 'd9', details: {}, created_at: ago(30) }, { id: 2, actor: 'device', action: 'policy.applied', device_id: 'd0', details: { version: 4 }, created_at: ago(70) },
  { id: 1, actor: 'you@demo', action: 'device_policies.update', device_id: null, details: { name: 'Standard', packages: { to: policies[0].packages } }, created_at: ago(75) },
]
const locations: Loc[] = devices.filter(d => d.lat).flatMap((d, i) => Array.from({ length: 24 }, (_, n) => ({ id: i * 100 + n, device_id: d.id, lat: d.lat! + Math.sin(n / 3 + i) * 0.0011 * n, lng: d.lng! - n * 0.0013 + Math.cos(n) * 0.0007, accuracy: 9 + (n % 5) * 4, recorded_at: ago(5 + n * 15) })))
const apps = ['com.google.android.youtube|YouTube', 'com.dts.freefireth|Free Fire', 'com.whatsapp|WhatsApp', 'com.android.chrome|Chrome', 'com.google.android.apps.maps|Maps', 'com.instagram.android|Instagram', 'com.google.android.gm|Gmail', 'com.sec.android.app.camera|Camera'].map(s => ({ p: s.split('|')[0], n: s.split('|')[1] }))
// Drawn stand-ins for real photos: front or back, with a crack when damaged
const picture = (name: string) => { const [tab, side, state] = name.split('|')
  if (side === 'p') return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="640" viewBox="0 0 900 640"><rect width="900" height="640" fill="#cfd9d3"/><circle cx="450" cy="215" r="105" fill="#b98a63"/><path d="M345 200c0-80 50-115 105-115s105 35 105 115c-40-45-170-45-210 0Z" fill="#33251c"/><path d="M215 640c0-190 105-275 235-275s235 85 235 275Z" fill="#0b5d57"/><rect x="330" y="455" width="240" height="160" rx="12" fill="#101c1b"/><rect x="342" y="467" width="216" height="136" rx="5" fill="#f2a33a"/></svg>`)
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="640" viewBox="0 0 900 640"><rect width="900" height="640" fill="${side === 'f' ? '#c9b79c' : '#b9a78c'}"/><path d="M0 470h900M0 160h900M300 0v160M620 470v170M180 160v310" stroke="#a89474" stroke-width="5"/><g transform="rotate(${side === 'f' ? -4 : 5} 450 320)"><rect x="130" y="110" width="640" height="420" rx="30" fill="#0008" transform="translate(12 16)"/><rect x="130" y="110" width="640" height="420" rx="30" fill="${side === 'f' ? '#101c1b' : '#8fa39d'}"/>${side === 'f' ? `<rect x="158" y="138" width="584" height="364" rx="10" fill="#0b5d57"/><text x="450" y="345" font-family="sans-serif" font-weight="700" font-size="74" fill="#fff" text-anchor="middle">${tab}</text>` : '<circle cx="195" cy="178" r="30" fill="#22302e"/><circle cx="195" cy="178" r="13" fill="#4d6a70"/>'}${state === 'damaged' ? '<path d="m700 120-70 120 60 40-110 80 40 40-90 90M630 240l-130-20M580 360l-140 10" stroke="#fff" stroke-width="5" fill="none"/>' : state === 'marks' ? '<path d="m560 190 110 60M540 230l90 50" stroke="#ffffffaa" stroke-width="5"/>' : ''}</g></svg>`) }
const handovers: Handover[] = ([['Tab 05', 'Karan Mehta', 'E05', 'Aman Tiwari', 'E07', 'good', 'charger,cable,cover', 82, '', 90], ['Tab 09', 'Faiz Ansari', 'E09', 'Imran Ali', 'E03', 'marks', 'charger,cable', 47, 'Scratch near the camera.', 1500], ['Tab 02', 'Sana Khan', 'E02', 'Ravi Verma', 'E01', 'good', 'charger,cable,pen', 91, '', 3100], ['Tab 10', 'Meera Nair', 'E10', 'Pooja Sahu', 'E06', 'damaged', 'cable', 22, 'Fell from the rack. The screen is cracked but touch still works.', 6200]] as const)
  .map(([tablet, from_name, from_code, to_name, to_code, condition, parts, battery, remarks, m], i) => ({ id: 'h' + i, no: 4 - i, device_id: null, tablet, from_name, from_code, from_phone: '', to_name, to_code, to_phone: '', condition, accessories: parts.split(','), battery, remarks, holder_id: 'e' + (+from_code.slice(1) - 1), holder_name: from_name, place: i === 2 ? '' : 'Main office', spots: [0, 1, 2].map(n => ({ lat: +((i === 2 ? 23.2685 : 23.2599) + n * .00004).toFixed(6), lng: +((i === 2 ? 77.3072 : 77.4126) + n * .00003).toFixed(6), acc: 14 + n * 3, at: ago(m) })), from_employee: 'e' + (+from_code.slice(1) - 1), to_employee: 'e' + (+to_code.slice(1) - 1), photos: ['f', 'b', 'p'].map(s => `${tablet}|${s}|${condition}`), status: 'done', accepted_at: i === 3 ? null : ago(m), created_at: ago(m) }))
const profiles: Profile[] = [{ id: 'me', email: 'you@demo', full_name: 'Demo admin', role: 'super_admin' }, { id: 'u2', email: 'manager@demo', full_name: 'Store manager', role: 'viewer' }]
const deviceEvents: DeviceEvent[] = devices.filter(d => d.model).flatMap((d, i) => ([['boot', '', 420], ['net_on', '', 419], ['charge_on', '', 300], ['charge_off', '', 200], ['app_added', 'Instagram', 95], ['net_off', '', 50], ['net_on', '', 47]] as [string, string, number][]).map(([type, detail, m], n) => ({ id: i * 10 + n, device_id: d.id, type, detail, at: ago(Math.max(4, m + ((i * 37) % 90) - 45)) })))
let pin = false, push: { topic: string; types: string[] } | null = null
const log = (action: string, device_id: string | null = null, details = {}) => audit.unshift({ id: audit.length + 1, actor: 'you@demo', action, device_id, details, created_at: ago(0) })
// Four people share each tablet
const tabletStaff: Staff[] = devices.flatMap((d, i) => [0, 1, 3, 6].map(n => ({ device_id: d.id, employee_id: 'e' + (i + n) % 10 })))
const staffOf = (id: string) => tabletStaff.filter(s => s.device_id === id).map(s => employees.find(e => e.id === s.employee_id)?.name).filter(x => x !== undefined).sort()
function setStaff(keep: (s: Staff) => boolean, add: Staff[]) {
  const next = tabletStaff.filter(keep); for (const s of add) if (!next.some(x => x.device_id === s.device_id && x.employee_id === s.employee_id)) next.push(s)
  tabletStaff.splice(0, tabletStaff.length, ...next)
  for (const d of devices) { const on = next.filter(s => s.device_id === d.id); if (!on.some(s => s.employee_id === d.employee_id)) d.employee_id = on.length === 1 ? on[0].employee_id : null }
}
const view = (): Device[] => devices.map(d => {
  const p = policies.find(x => x.id === d.own_policy) ?? policies.find(x => x.is_default)!, e = employees.find(x => x.id === d.employee_id)
  return { ...d, policy_id: p.id, uses_default_policy: !d.own_policy, policy_name: p.name, policy_target_version: p.version, staff: staffOf(d.id), employee_name: e?.name ?? null, employee_code: e?.code ?? null, department: e?.department ?? null,
    online: d.enrollment_state === 'active' && !!d.last_seen_at && Date.now() - +new Date(d.last_seen_at) < settings.offline_minutes * 60000, urgent: !!d.lost_since || alerts.some(a => a.device_id === d.id && a.type === 'left_area' && !a.resolved_at), live_now: settings.always_live || !!d.live || !!d.lost_since || alerts.some(a => a.device_id === d.id && a.type === 'left_area' && !a.resolved_at), open_alerts: alerts.filter(a => a.device_id === d.id && !a.resolved_at).length } as Device
})
const tables: Record<string, () => unknown[]> = {
  device_overview: view, employees: () => employees, device_policies: () => policies, device_commands: () => commands, alerts: () => alerts, audit_logs: () => audit, device_locations: () => locations,
  handovers: () => handovers, tablet_staff: () => tabletStaff,
  handover_today: () => devices.filter(d => staffOf(d.id).length && d.enrollment_state !== 'revoked').map(d => { const e = employees.find(x => x.id === d.employee_id), h = handovers.find(x => x.tablet === d.name && x.created_at.slice(0, 10) === ago(0).slice(0, 10)) ?? (['d1', 'd2', 'd3', 'd5', 'd7'].includes(d.id) ? { no: 4, created_at: ago(200 + +d.id.slice(1) * 9), from_name: employees[(+d.id.slice(1) + 3) % 10].name, to_name: e?.name ?? staffOf(d.id)[0] } : null); return { device_id: d.id, tablet: d.name, employee_id: e?.id ?? null, employee: e?.name ?? null, employee_code: e?.code ?? null, phone: e?.phone ?? null, staff: staffOf(d.id), no: h?.no ?? null, done_at: h?.created_at ?? null, from_name: h?.from_name ?? null, to_name: h?.to_name ?? null, expected: true } }),
  handover_misses: () => { const y = (n: number) => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }; return [[2, 'd4', 'e4'], [5, 'd9', 'e9'], [6, 'd9', 'e9'], [8, 'd0', 'e0']].map(([n, device_id, employee_id]) => ({ day: y(n as number), device_id, employee_id })) }, settings: () => [settings], zones: () => zones, device_events: () => deviceEvents, profiles: () => profiles, device_apps: () => devices.filter(d => d.model).map(d => ({ device_id: d.id, apps })),
}
const raw = (t: string) => (t === 'devices' ? devices : tables[t]()) as unknown as Record<string, unknown>[]
const fix = (t: string, r: object) => { const o = { ...r } as Record<string, unknown>; if (t === 'devices' && 'policy_id' in o) { o.own_policy = o.policy_id; delete o.policy_id } return o }
const alive = (d: Raw) => d.enrollment_state === 'active' && Date.now() - +new Date(d.last_seen_at ?? 0) < settings.offline_minutes * 60000
const event = (device_id: string, type: string, detail = '') => deviceEvents.unshift({ id: Date.now() + Math.random(), device_id, type, detail, at: ago(0) })
/** The sample tablet answers a command the way a real one does. */
function carryOut(c: Command, d: Raw) {
  setTimeout(() => { c.status = 'delivered' }, 1200)
  setTimeout(() => {
    Object.assign(c, { status: 'applied', result: c.type === 'message' ? 'Shown' : c.type === 'reboot' ? 'Restarting' : 'Done', finished_at: ago(0) }); d.last_seen_at = ago(0)
    if (c.type === 'reboot') { event(d.id, 'shutdown'); setTimeout(() => event(d.id, 'boot'), 6000) }
    if (c.type === 'update') { d.app_version = '1.0.121'; event(d.id, 'app_updated', '1.0.121') }
    if (c.type === 'clear_restrictions') d.policy_state = 'released'
    if (c.type === 'release') Object.assign(d, { is_device_owner: false, policy_state: 'not_device_owner' })
    if (c.type === 'message') setTimeout(() => { c.result = 'Read' }, 5000)
  }, 3000)
}
/** A tablet added in the demo comes online by itself, as if the code had been typed on it. */
function join(id: string) {
  const d = devices.find(x => x.id === id); if (!d || d.enrollment_state === 'active') return
  const z = zones.find(x => x.id === d.zone_id) ?? zones[0]
  Object.assign(d, { enrollment_state: 'active', enrolled_at: ago(0), last_seen_at: ago(0), location_at: ago(0), battery: 100, charging: false, network: 'wifi', free_storage_mb: 88000, model: 'SM-X400', manufacturer: 'samsung', android_version: '16', app_version: '1.0.121', is_device_owner: true, location_permission: true, location_enabled: true, policy_state: 'applied', lat: z.lat + (Math.random() - .5) * .006, lng: z.lng + (Math.random() - .5) * .006, accuracy: 15 })
  event(id, 'boot'); event(id, 'net_on')
}
let beat = 0
if (isDemoRun()) setInterval(() => {
  beat++
  for (const [i, d] of devices.entries()) {
    if (!alive(d)) continue
    d.policy_version = (policies.find(x => x.id === d.own_policy) ?? policies.find(x => x.is_default)!).version
    const moves = moving.includes(d.id) || d.live || d.lost_since
    if (moves || beat % 4 === i % 4) { d.last_seen_at = ago(0); d.location_at = ago(0) }
    if (moves) { const t = beat / 5 + i; d.lat! += Math.cos(t) * 0.00022; d.lng! += Math.sin(t) * 0.00026; if (beat % 3 === 0) locations.push({ id: Date.now() + i, device_id: d.id, lat: d.lat!, lng: d.lng!, accuracy: 9, recorded_at: ago(0) }) }
    if (beat % 20 === i) d.battery = Math.max(5, Math.min(100, d.battery! + (d.charging ? 1 : -1)))
  }
  if (beat % 5 === 0) { const d = devices.filter(alive)[beat / 5 % 7]; if (d) { const [type, detail] = [['net_on', ''], ['charge_on', ''], ['app_added', 'Calculator'], ['charge_off', '']][beat / 5 % 4]; event(d.id, type, detail) } }
}, 3000)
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
    for (const r of raw(t)) if (ids === true || ids.includes(r.id as string)) { Object.assign(r, fix(t, patch)); if (t === 'devices' && r.employee_id) setStaff(() => true, [{ device_id: r.id as string, employee_id: r.employee_id as string }]); if (t === 'device_policies') r.version = (r.version as number) + 1; log(t + '.update', t === 'devices' ? (r.id as string) : null, { name: r.name }) }
  },
  async remove(t, id) { const a = raw(t); a.splice(a.findIndex(r => r.id === id), 1); if (t === 'employees') setStaff(s => s.employee_id !== id, []); log(t + '.delete') },
  async photos(paths) { return Object.fromEntries(paths.map(p => [p, picture(p)])) },
  async removePhotos() {},
  async rpc<T>(name: string, a: any = {}) {
    let out: unknown
    if (name === 'employees_with_pin') out = employees.map(e => e.id)
    else if (name === 'set_tablet_staff') { setStaff(s => s.device_id !== a.p_device || a.p_people.includes(s.employee_id), a.p_people.map((employee_id: string) => ({ device_id: a.p_device, employee_id }))); log('device.people', a.p_device, { people: staffOf(a.p_device).join(', ') }) }
    else if (name === 'set_employee_tablets') { setStaff(s => s.employee_id !== a.p_employee || a.p_devices.includes(s.device_id), a.p_devices.map((device_id: string) => ({ device_id, employee_id: a.p_employee }))); log('employee.tablets', null, { name: employees.find(e => e.id === a.p_employee)?.name }) }
    else if (name === 'import_employees') { let ok = 0; const bad: object[] = []; a.p_rows.forEach((x: any, i: number) => { const why = !x.name ? 'Name is missing' : !/^[A-Za-z0-9-]{2,20}$/.test(x.code) ? 'ID must have 2 to 20 letters or digits' : !/^\d{6,12}$/.test(x.pin) ? 'PIN must be 6 to 12 digits' : ''; if (why) return bad.push({ row: i + 1, code: x.code, why }); const e = { id: uid(), code: x.code.toUpperCase(), name: x.name, phone: x.phone || null, department: x.department || null, active: true }; employees.push(e); const names = x.tablet.toLowerCase().split(/\s*[;,]\s*/); setStaff(() => true, devices.filter(y => names.includes(y.name.toLowerCase())).map(y => ({ device_id: y.id, employee_id: e.id }))); ok++ }); out = { ok, bad } }
    else if (name === 'issue_enrollment_code') { out = 'K7M2X-9QHTB'; log('device.enrollment_code', a.p_device); setTimeout(() => join(a.p_device), 6000) }
    else if (name === 'has_recovery_pin') out = pin
    else if (name === 'set_recovery_pin') { if (a.p_pin.length < 8) throw new Error('recovery_pin_min_8'); pin = true; log('recovery_pin.set') }
    else if (name === 'send_command') { const ok = devices.filter(d => a.p_devices.includes(d.id) && d.enrollment_state === 'active'); ok.forEach(d => { const c: Command = { id: uid(), device_id: d.id, type: a.p_type, payload: a.p_payload ?? {}, status: 'pending', result: null, created_at: ago(0), finished_at: null }; commands.unshift(c); log('command.' + a.p_type, d.id); if (alive(d)) carryOut(c, d) }); out = ok.length }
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
