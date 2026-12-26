import type React from 'react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { db, explain, isDemo, type Device, type Profile, type Query } from './api'

export const Me = createContext<Profile>(null!)
export const useMe = () => { const me = useContext(Me); return { me, canManage: me.role === 'admin' || me.role === 'super_admin', isSuper: me.role === 'super_admin' } }

// Pages open at once with what was loaded before, and refresh behind the scenes
const seen = new Map<string, unknown[]>()
export const forget = () => seen.clear()
const keep = (key: string, rows: unknown[]) => { seen.delete(key); seen.set(key, rows); if (seen.size > 80) seen.delete(seen.keys().next().value!) }

/** Loads a table and keeps it fresh. Old data stays on screen when a refresh fails. */
export function useList<T>(table: string, q: Query = {}, everyMs = 20000) {
  const key = JSON.stringify([table, q]), [data, setData] = useState<T[] | null>(() => (seen.get(key) as T[]) ?? null), [error, setError] = useState('')
  const latest = useRef(key)
  latest.current = key
  const reload = useCallback(async () => {
    const [t, query] = JSON.parse(key)
    try { const r = await db.list<T>(t, query); keep(key, r); if (latest.current === key) { setData(r); setError('') } } catch (e) { if (latest.current === key) setError(explain(e)) }
  }, [key])
  useEffect(() => { setData((seen.get(key) as T[]) ?? null); reload() }, [reload])
  useEffect(() => { if (!everyMs) return; const i = setInterval(() => document.hidden || reload(), isDemo ? 3000 : everyMs); const back = () => document.hidden || reload(); document.addEventListener('visibilitychange', back); return () => { clearInterval(i); document.removeEventListener('visibilitychange', back) } }, [reload, everyMs])
  return { data, error, reload }
}

let push: (m: string, bad?: boolean) => void = () => {}
export const toast = (m: string, bad = false) => push(m, bad)
/** Runs an action; shows the result as a toast. Returns true on success. */
export async function run(fn: () => Promise<unknown>, ok: string) { try { await fn(); if (ok) toast(ok); return true } catch (e) { toast(explain(e), true); return false } }
export function Toasts() {
  const [list, set] = useState<{ id: number; m: string; bad: boolean }[]>([])
  useEffect(() => { push = (m, bad = false) => { const id = Math.random(); set(l => [...l.slice(-1), { id, m, bad }]); setTimeout(() => set(l => l.filter(x => x.id !== id)), bad ? 7000 : 3500) } }, [])
  return <div role="status" className="fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2">{list.map(t => <div key={t.id} className={`max-w-md rounded-md px-4 py-3 text-white shadow-lg ${t.bad ? 'bg-bad' : 'bg-ink'}`}>{t.m}</div>)}</div>
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onCancel={e => { e.preventDefault(); onClose() }} aria-label={title} className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] rounded-lg bg-white p-0 text-ink backdrop:bg-ink/50 ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
    <div className="flex items-center justify-between border-b border-line py-2 pr-2 pl-5"><h2 className="text-lg font-semibold">{title}</h2><button className="grid size-10 place-items-center rounded-md hover:bg-paper" onClick={onClose} aria-label="Close"><X size={20} /></button></div>
    <div className="p-5">{children}</div>
  </dialog>
}
export function Confirm({ title, text, action, bad, onYes, onClose }: { title: string; text: string; action: string; bad?: boolean; onYes: () => Promise<unknown>; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return <Modal title={title} onClose={onClose}><p className="mb-5 text-mute">{text}</p><div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button>
    <button className={`btn ${bad ? 'btn-bad' : 'btn-main'}`} disabled={busy} onClick={async () => { setBusy(true); await onYes(); onClose() }}>{action}</button></div></Modal>
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="block"><span className="mb-1 block font-medium">{label}</span>{children}{hint && <span className="mt-1 block text-sm text-mute">{hint}</span>}</label>
export const Check = ({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) =>
  <label className="flex gap-3 py-2"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand" checked={value} disabled={disabled} onChange={e => onChange(e.target.checked)} /><span><span className="font-medium">{label}</span>{hint && <span className="block text-sm text-mute">{hint}</span>}</span></label>

export const Head = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-3xl font-bold">{title}</h1>{sub && <p className="mt-1 text-mute">{sub}</p>}</div><div className="flex flex-wrap gap-2">{children}</div></div>
export const Empty = ({ children }: { children: ReactNode }) => <div className="px-5 py-10 text-center text-mute">{children}</div>
export function Loaded<T>({ q, empty, children }: { q: { data: T[] | null; error: string }; empty: ReactNode; children: (d: T[]) => ReactNode }) {
  return <>{q.error && <p role="alert" className="border-b border-line bg-bad-soft px-4 py-3 text-bad">{q.error}{q.data && ' Showing the last loaded data.'}</p>}{q.data ? (q.data.length ? children(q.data) : <Empty>{empty}</Empty>) : !q.error && <Empty>Loading...</Empty>}</>
}
type Tone = 'good' | 'bad' | 'warn' | 'off'
export const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`inline-block rounded px-2 py-0.5 text-sm font-medium whitespace-nowrap ${{ good: 'bg-brand-soft text-brand', bad: 'bg-bad-soft text-bad', warn: 'bg-warn-soft text-warn', off: 'bg-[#eceeeb] text-mute' }[tone]}`}>{children}</span>
// A tablet reports at least every 15 minutes, also while it sleeps. The server calls it offline only later (Settings).
export const quiet = (d: Device) => d.online && Date.now() - +new Date(d.last_seen_at ?? 0) > 20 * 60000
export const reporting = (d: Device) => d.online && !quiet(d)
export const DeviceTag = ({ d }: { d: Device }) => d.enrollment_state === 'pending' ? <Tag tone="off">Not enrolled</Tag> : d.enrollment_state === 'revoked' ? <Tag tone="off">Removed</Tag> : quiet(d) ? <Tag tone="warn">Not reporting</Tag> : d.online ? <Tag tone="good">Online</Tag> : <Tag tone="bad">Offline</Tag>
export function PolicyTag({ d }: { d: Device }) {
  if (d.enrollment_state !== 'active') return <Tag tone="off">Not enrolled</Tag>
  if (!d.is_device_owner) return <Tag tone="warn">No device control</Tag>
  if (d.policy_state === 'released') return <Tag tone="warn">Rules cleared</Tag>
  if (d.policy_version !== d.policy_target_version) return reporting(d) ? <Tag tone="warn">Applying</Tag> : <Tag tone="off">When it reconnects</Tag>
  return d.policy_state === 'failed' ? <Tag tone="bad">Partly applied</Tag> : <Tag tone="good">Applied</Tag>
}
export const StatusTag = ({ s }: { s: string }) => <Tag tone={({ applied: 'good', failed: 'bad', expired: 'off' } as Record<string, Tone>)[s] ?? 'warn'}>{s[0].toUpperCase() + s.slice(1)}</Tag>

/** The same tablet as a solid object. It turns towards the pointer; the level on its screen is the battery. */
export function Tablet3D({ d, children, flipped }: { d: Device; children?: ReactNode; flipped?: ReactNode }) {
  const on = reporting(d), lost = !!d.lost_since, off = d.enrollment_state !== 'active'
  return <span className={`t3 ${children ? 't3-big' : ''} ${lost ? 't3-lost' : on ? '' : 't3-off'}`} aria-hidden={children ? undefined : true}><span className="t3-body"><span className="t3-back">{flipped}</span><span className="t3-side t3-right" /><span className="t3-side t3-left" /><span className="t3-side t3-top" /><span className="t3-side t3-bottom" />
    <span className="t3-front"><span className="t3-screen">{!off && <span className="t3-level" style={children ? { width: `${Math.max(2, d.battery ?? 0)}%` } : { height: `${Math.max(4, d.battery ?? 0)}%` }} />}{children}<span className="t3-glare" /></span></span>{!children && d.open_alerts > 0 && <span className="t3-dot" />}</span></span>
}
/** Put on a container: the 3D tablet under the pointer leans towards it. */
export const lean = {
  onPointerMove: (e: React.PointerEvent) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-lean]'); if (!t) return
    const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5
    t.style.setProperty('--ry', `${x * 56}deg`); t.style.setProperty('--rx', `${-y * 40}deg`); t.style.setProperty('--gx', `${50 + x * 100}%`)
  },
  onPointerOut: (e: React.PointerEvent) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-lean]'); if (!t || t.contains(e.relatedTarget as Node)) return
    for (const v of ['--ry', '--rx', '--gx']) t.style.removeProperty(v)
  },
}

/** A tablet drawn as one: the level is its battery, the colour its state, the amber dot an open alert. */
export function Slab({ d, big, dark }: { d: Device; big?: boolean; dark?: boolean }) {
  const on = reporting(d), lost = !!d.lost_since, off = d.enrollment_state !== 'active'
  const [frame, fill] = dark ? (lost ? ['border-[#ff9a7d]', 'bg-[#ff9a7d]'] : off ? ['border-dashed border-[#5d8580]', ''] : on ? ['border-[#a9dccf]', 'bg-[#5cc4ae]'] : ['border-[#5d8580]', 'bg-[#416864]']) : lost ? ['border-bad', 'bg-bad'] : off ? ['border-dashed border-[#b3bfba]', ''] : on ? ['border-brand', 'bg-brand'] : ['border-[#8a9691]', 'bg-[#b9c3bf]']
  return <span aria-hidden="true" className={`relative block shrink-0 border-2 p-[3px] ${dark ? 'bg-side' : 'bg-white'} ${frame} ${big ? 'h-24 w-[70px] rounded-[9px]' : 'h-[68px] w-[50px] rounded-[7px]'}`}><span className="flex h-full items-end overflow-hidden rounded-[3px]">{!off && <span className={`w-full transition-[height] duration-700 motion-reduce:transition-none ${fill}`} style={{ height: `${Math.max(4, d.battery ?? 0)}%` }} />}</span>{d.open_alerts > 0 && <span className={`absolute -top-1.5 -right-1.5 size-4 rounded-full border-2 bg-amber ${dark ? 'border-side' : 'border-white'}`} />}</span>
}
export const LiveTag = ({ d }: { d: Device }) => d.lost_since ? <Tag tone="bad">Lost mode</Tag> : d.live_now && reporting(d) ? <Tag tone="good">Live</Tag> : null

export const time = (t: string | null) => t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'
export function since(t: string | null) {
  if (!t) return 'Never'
  const m = Math.max(0, Math.round((Date.now() - +new Date(t)) / 60000))
  const s = Math.max(0, Math.round((Date.now() - +new Date(t)) / 1000))
  return s < 10 ? 'Just now' : s < 60 ? `${s} sec ago` : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`
}
export const commandNames: Record<string, string> = { sync: 'Sync now', lock: 'Lock screen', ring: 'Ring', message: 'Message', reboot: 'Restart', clear_restrictions: 'Clear all rules', release: 'Remove device control', update: 'Update app' }
const actionNames: Record<string, string> = {
  'devices.insert': 'Added tablet', 'devices.update': 'Changed tablet', 'devices.delete': 'Deleted tablet', 'employees.insert': 'Added employee', 'employees.update': 'Changed employee', 'employees.delete': 'Deleted employee',
  'device_policies.insert': 'Created policy', 'device_policies.update': 'Changed policy', 'device_policies.delete': 'Deleted policy', 'profiles.update': 'Changed user role', 'settings.update': 'Changed settings', 'device.enrolled': 'Tablet enrolled',
  'device.enrollment_code': 'Created enrollment code', 'employee.pin_set': 'Set employee PIN', 'employee.login': 'Employee signed in', 'recovery_pin.set': 'Changed recovery PIN', 'policy.applied': 'Policy applied', 'policy.failed': 'Policy partly applied',
  'zones.insert': 'Added area', 'zones.update': 'Changed area', 'zones.delete': 'Deleted area', 'push.new_topic': 'Set up phone alerts', 'handover.added': 'Tablet handed over', 'handover.new_link': 'Replaced the handover link', 'device.people': 'Changed the people on a tablet', 'employee.tablets': 'Changed the tablets of an employee',
  'policy.released': 'Rules cleared', 'policy.not_device_owner': 'No device control', 'policy.unknown': 'Policy not applied yet',
}
export function actionName(a: string) {
  if (actionNames[a]) return actionNames[a]
  const [, type, result] = a.split('.')
  return a.startsWith('command.') ? `${commandNames[type] ?? type}: ${result === 'applied' ? 'done' : result ?? 'sent'}` : a
}

export const alertNames: Record<string, string> = { left_area: 'Left the area', offline: 'Offline', low_battery: 'Low battery', location_off: 'Location off', policy_failed: 'Policy problem', switched_off: 'Switched off', handover_missing: 'Handover not filled in' }
export const eventNames: Record<string, string> = { boot: 'Tablet started', shutdown: 'Tablet switched off', charge_on: 'Charging started', charge_off: 'Charging stopped', net_on: 'Internet connected', net_off: 'Internet lost', gps_on: 'Location switched on', gps_off: 'Location switched off', app_added: 'App installed', app_removed: 'App removed', app_updated: 'DeviceGuard updated', area_out: 'Left the area', area_in: 'Back in the area' }

type Cell = string | number | boolean | null | undefined
/** An Excel file with pictures in it. Row 0 is the first row under the headings; columns count from 0. */
export async function excel(name: string, head: string[], rows: Cell[][], pictures: { row: number; column: number; content: Blob; width: number; height: number }[], rowHeight: number) {
  const { default: write } = await import('write-excel-file/browser')
  const data = [head.map(value => ({ value, fontWeight: 'bold' as const })), ...rows.map(r => r.map(c => ({ value: c === '' || c == null ? undefined : typeof c === 'string' && /^[=+\-@\t\r]/.test(c) ? `'${c}` : c, height: rowHeight, alignVertical: 'center' as const, wrap: true })))]
  await write(data as never, { columns: head.map(h => ({ width: /^(Front|Back|Photo)/.test(h) ? 23 : h === 'No.' || h === 'ID' || h === 'Battery %' ? 10 : h === 'Remarks' ? 34 : 19 })), stickyRowsCount: 1,
    images: pictures.map(p => ({ content: p.content, contentType: 'image/jpeg', width: p.width, height: p.height, dpi: 96, anchor: { row: p.row + 2, column: p.column + 1 }, offsetX: 3, offsetY: 3 })) } as never).toFile(`${name}-${new Date().toISOString().slice(0, 10)}.xlsx`)
}
export async function download(name: string, kind: 'csv' | 'xlsx', head: string[], rows: Cell[][]) {
  const file = `${name}-${new Date().toISOString().slice(0, 10)}.${kind}`
  // Text starting with = + - @ could run as a formula in Excel
  const safe = (c: Cell) => typeof c === 'string' && /^[=+\-@\t\r]/.test(c) ? `'${c}` : c ?? ''
  if (kind === 'xlsx') {
    const { default: write } = await import('write-excel-file/browser')
    const data = [head.map(value => ({ value, fontWeight: 'bold' as const })), ...rows.map(r => r.map(c => { const v = safe(c); return { value: typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v } }))]
    await write(data, { columns: head.map(() => ({ width: 20 })) }).toFile(file)
    return
  }
  const csv = [head, ...rows].map(r => r.map(c => `"${String(safe(c)).replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Who has the tablet now, in a few words */
export const holder = (d: Device) => d.employee_name ?? (d.staff.length ? `${d.staff.length} ${d.staff.length === 1 ? 'person' : 'people'}, not known who has it` : 'Nobody assigned')
/** Tick several from a list that can be searched */
export function Pick({ label, items, value, onChange, find, empty }: { label: string; items: { id: string; name: string; more?: string }[]; value: string[]; onChange: (ids: string[]) => void; find: string; empty: string }) {
  const [text, setText] = useState(''), [start] = useState(value), rows = [...items].sort((a, b) => +start.includes(b.id) - +start.includes(a.id)).filter(i => `${i.name} ${i.more ?? ''}`.toLowerCase().includes(text.trim().toLowerCase()))
  return <fieldset><legend className="mb-1 font-medium">{label} <span className="font-normal text-mute">({value.length} selected)</span></legend>
    <div className="overflow-hidden rounded-[5px] border border-line">{items.length > 6 && <input className="w-full border-b border-line px-3 py-2.5 outline-none focus:bg-paper" aria-label={find} placeholder={find} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && e.preventDefault()} />}
      <div className="max-h-52 overflow-y-auto px-3 py-1">{rows.map(i => <label key={i.id} className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-brand" checked={value.includes(i.id)} onChange={e => onChange(e.target.checked ? [...value, i.id] : value.filter(x => x !== i.id))} /><span className="min-w-0"><span className="font-medium">{i.name}</span>{i.more && <span className="block truncate text-sm text-mute">{i.more}</span>}</span></label>)}{!rows.length && <p className="py-2 text-mute">{items.length ? 'Nothing matches.' : empty}</p>}</div></div></fieldset>
}
