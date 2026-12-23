import { useState } from 'react'
import { Link } from 'react-router-dom'
import { db, type Alert, type Audit, type Command, type Device } from '../api'
import { Head, Loaded, StatusTag, Tag, actionName, commandNames, run, time, useList, useMe } from '../ui'

const useNames = () => { const q = useList<Device>('device_overview', {}, 60000); return { list: q.data ?? [], link: (id: string | null) => id ? <Link className="text-brand hover:underline" to={'/devices/' + id}>{q.data?.find(d => d.id === id)?.name ?? 'Deleted tablet'}</Link> : '-' } }
export function Commands() {
  const [s, setS] = useState(''), q = useList<Command>('device_commands', { eq: s ? { status: s } : {}, order: 'created_at', desc: true, limit: 300 }, 10000), n = useNames()
  return <><Head title="Commands" sub="Commands wait up to 24 hours for a tablet that is off or offline."><select className="field w-auto" aria-label="Status" value={s} onChange={e => setS(e.target.value)}><option value="">All</option>{['pending', 'delivered', 'applied', 'failed', 'expired'].map(x => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select></Head>
    <div className="card overflow-x-auto"><Loaded q={q} empty="No commands here. Send one from a tablet's page.">{c => <table className="tbl"><thead><tr><th>Sent</th><th>Tablet</th><th>Command</th><th>Status</th><th>Result</th></tr></thead><tbody>{c.map(x => <tr key={x.id}><td className="whitespace-nowrap">{time(x.created_at)}</td><td>{n.link(x.device_id)}</td><td>{commandNames[x.type]}{x.payload?.text && <span className="block text-sm text-mute">{x.payload.text}</span>}</td><td><StatusTag s={x.status} /></td><td>{x.result ?? '-'}</td></tr>)}</tbody></table>}</Loaded></div></>
}
export function Alerts() {
  const [open, setOpen] = useState(true), q = useList<Alert>('alerts', { ...(open ? { isNull: 'resolved_at' } : {}), order: 'created_at', desc: true, limit: 300 }), n = useNames(), { canManage } = useMe()
  const types: Record<string, string> = { offline: 'Offline', low_battery: 'Low battery', location_off: 'Location off', policy_failed: 'Policy problem' }
  return <><Head title="Alerts" sub="Alerts close by themselves when the problem is gone."><select className="field w-auto" aria-label="Show" value={+open} onChange={e => setOpen(e.target.value === '1')}><option value="1">Open</option><option value="0">Open and closed</option></select></Head>
    <div className="card overflow-x-auto"><Loaded q={q} empty="No open alerts.">{a => <table className="tbl"><thead><tr><th>Since</th><th>Tablet</th><th>Problem</th><th></th></tr></thead><tbody>{a.map(x => <tr key={x.id}><td className="whitespace-nowrap">{time(x.created_at)}</td><td>{n.link(x.device_id)}</td><td><b className="font-medium">{types[x.type] ?? x.type}</b><span className="block text-mute">{x.message}</span></td><td className="text-right">{x.resolved_at ? <Tag tone="off">Closed {time(x.resolved_at)}</Tag> : canManage && <button className="btn" onClick={async () => { await run(() => db.rpc('resolve_alert_by_id', { p_alert: x.id }), 'Alert closed'); q.reload() }}>Close</button>}</td></tr>)}</tbody></table>}</Loaded></div></>
}
export function detail(d: Record<string, unknown>) {
  const show = (v: unknown) => v == null || v === '' ? 'none' : Array.isArray(v) ? v.join(', ') || 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v)
  return Object.entries(d).filter(([k, v]) => k !== 'block_rev' && v != null && !(Array.isArray(v) && !v.length)).map(([k, v]) => { const c = v as { from?: unknown; to?: unknown }, label = k.replaceAll('_', ' '); return c && typeof c === 'object' && 'to' in c ? `${label}: ${show(c.from)} → ${show(c.to)}` : k === 'name' ? show(v) : `${label}: ${show(v)}` }).join('; ')
}
export function AuditLog() {
  const [dev, setDev] = useState(''), [day, setDay] = useState(''), n = useNames()
  const q = useList<Audit>('audit_logs', { eq: dev ? { device_id: dev } : {}, ...(day ? { gte: ['created_at', new Date(day + 'T00:00:00').toISOString()], lte: ['created_at', new Date(day + 'T23:59:59.999').toISOString()] } : {}), order: 'created_at', desc: true, limit: 300 })
  return <><Head title="Audit log" sub="Who changed what, and what the tablets confirmed. Shows the latest 300."><select className="field w-auto" aria-label="Tablet" value={dev} onChange={e => setDev(e.target.value)}><option value="">All tablets</option>{n.list.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select><input type="date" aria-label="Day" className="field w-auto" value={day} onChange={e => setDay(e.target.value)} /></Head>
    <div className="card overflow-x-auto"><Loaded q={q} empty="Nothing recorded for this selection.">{a => <table className="tbl"><thead><tr><th>Time</th><th>By</th><th>Action</th><th>Tablet</th><th>Details</th></tr></thead><tbody>{a.map(x => <tr key={x.id}><td className="whitespace-nowrap">{time(x.created_at)}</td><td>{x.actor === 'device' ? 'Tablet' : x.actor}</td><td>{actionName(x.action)}</td><td>{n.link(x.device_id)}</td><td className="max-w-md min-w-48 break-words text-mute">{detail(x.details)}</td></tr>)}</tbody></table>}</Loaded></div></>
}
