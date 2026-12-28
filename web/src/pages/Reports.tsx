import { useState } from 'react'
import { db, type Alert, type Audit, type Device, type DeviceEvent, type Loc } from '../api'
import { Field, Head, actionName, download, eventNames, run, time, useList } from '../ui'
import { today } from './DevicePage'
import { detail } from './Logs'

export default function Reports() {
  const devices = useList<Device>('device_overview', { order: 'name' }), [f, set] = useState({ kind: 'devices', device: '', from: today(), to: today() }), [busy, setBusy] = useState(false)
  const kinds: Record<string, string> = { devices: 'Tablets and current status', locations: 'Location history', alerts: 'Alerts', events: 'Tablet activity', audit: 'Audit log' }, dated = f.kind !== 'devices', bad = dated && f.from > f.to
  const make = async (type: 'csv' | 'xlsx') => {
    setBusy(true)
    await run(async () => {
      const col = f.kind === 'locations' ? 'recorded_at' : f.kind === 'events' ? 'at' : 'created_at', name = (id: string | null) => devices.data?.find(d => d.id === id)?.name ?? ''
      const q = { eq: f.device ? { device_id: f.device } : {}, gte: [col, new Date(f.from + 'T00:00:00').toISOString()] as [string, string], lte: [col, new Date(f.to + 'T23:59:59.999').toISOString()] as [string, string], order: col, limit: 50000 }
      let head: string[], rows: (string | number | boolean | null)[][]
      if (f.kind === 'devices') { head = ['Tablet', 'Asset tag', 'Model', 'Wi-Fi MAC', 'MAC used on its Wi-Fi', 'With now', 'ID', 'All people', 'Department', 'Enrollment', 'Online', 'Last report', 'Battery %', 'Network', 'Device control', 'Policy', 'Policy state', 'Latitude', 'Longitude', 'Location time']; rows = (await db.list<Device>('device_overview', { order: 'name' })).filter(d => !f.device || d.id === f.device).map(d => [d.name, d.asset_tag, d.model, d.wifi_mac, d.wifi_mac_used, d.employee_name, d.employee_code, d.staff.join(', '), d.department, d.enrollment_state, d.online, time(d.last_seen_at), d.battery, d.network, d.is_device_owner, d.policy_name, d.policy_state, d.lat, d.lng, time(d.location_at)]) }
      else if (f.kind === 'locations') { head = ['Tablet', 'Time', 'Latitude', 'Longitude', 'Accuracy (m)']; rows = (await db.list<Loc>('device_locations', q)).map(l => [name(l.device_id), time(l.recorded_at), l.lat, l.lng, Math.round(l.accuracy ?? 0)]) }
      else if (f.kind === 'events') { head = ['Tablet', 'Time', 'Event', 'Details']; rows = (await db.list<DeviceEvent>('device_events', q)).map(e => [name(e.device_id), time(e.at), eventNames[e.type] ?? e.type, e.detail]) }
      else if (f.kind === 'alerts') { head = ['Tablet', 'Type', 'Message', 'Started', 'Closed']; rows = (await db.list<Alert>('alerts', q)).map(a => [name(a.device_id), a.type, a.message, time(a.created_at), a.resolved_at ? time(a.resolved_at) : 'Open']) }
      else { head = ['Time', 'By', 'Action', 'Tablet', 'Details']; rows = (await db.list<Audit>('audit_logs', q)).map(a => [time(a.created_at), a.actor, actionName(a.action), name(a.device_id), detail(a.details)]) }
      if (!rows.length) throw new Error('No records for this selection.')
      await download('deviceguard-' + f.kind, type, head, rows)
    }, 'Report downloaded')
    setBusy(false)
  }
  return <><Head title="Reports" /><div className="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
    <Field label="Report"><select className="field" value={f.kind} onChange={e => set({ ...f, kind: e.target.value })}>{Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field><Field label="Tablet"><select className="field" value={f.device} onChange={e => set({ ...f, device: e.target.value })}><option value="">All tablets</option>{devices.data?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
    {dated && <><Field label="From"><input type="date" className="field" value={f.from} onChange={e => set({ ...f, from: e.target.value || today() })} /></Field><Field label="To"><input type="date" className="field" value={f.to} onChange={e => set({ ...f, to: e.target.value || today() })} /></Field></>}
    {bad && <p role="alert" className="text-bad sm:col-span-2">"From" must be before "To".</p>}<div className="flex gap-2 sm:col-span-2"><button className="btn btn-main" disabled={busy || bad} onClick={() => make('xlsx')}>Download Excel</button><button className="btn" disabled={busy || bad} onClick={() => make('csv')}>Download CSV</button></div></div></>
}
