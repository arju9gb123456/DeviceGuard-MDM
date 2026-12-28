import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { db, explain, isOlder, latestApp, type Device, type Employee, type Policy } from '../api'
import { Confirm, DeviceTag, Field, Head, LiveTag, Loaded, Modal, Pick, PolicyTag, commandNames, quiet, reporting, run, since, toast, useList, useMe } from '../ui'

const filters: Record<string, [string, (d: Device) => boolean]> = {
  all: ['All tablets', () => true], online: ['Online', reporting], quiet: ['Not reporting', quiet], offline: ['Offline', d => d.enrollment_state === 'active' && !d.online], attention: ['Needs attention', d => d.open_alerts > 0],
  pending: ['Not enrolled', d => d.enrollment_state === 'pending'], unassigned: ['Nobody assigned', d => !d.staff.length && d.enrollment_state !== 'revoked'], few: ['Under 4 people', d => d.staff.length > 0 && d.staff.length < 4 && d.enrollment_state !== 'revoked'], revoked: ['Removed', d => d.enrollment_state === 'revoked'],
}
export default function Devices() {
  const q = useList<Device>('device_overview', { order: 'name' }), policies = useList<Policy>('device_policies', { order: 'name' }, 0), { canManage } = useMe()
  const [params, setParams] = useSearchParams(), show = params.get('show') ?? 'all', [find, setFind] = useState(''), [picked, setPicked] = useState<string[]>([]), [adding, setAdding] = useState(false), [bulk, setBulk] = useState('')
  const rows = (q.data ?? []).filter((filters[show] ?? filters.all)[1]).filter(d => `${d.name} ${d.asset_tag ?? ''} ${d.staff.join(' ')} ${d.model ?? ''} ${d.wifi_mac ?? ''} ${d.wifi_mac_used ?? ''}`.toLowerCase().includes(find.toLowerCase()))
  const [latest, setLatest] = useState<{ code: number; name: string } | null>(null), [updating, setUpdating] = useState(false)
  useEffect(() => { latestApp.then(setLatest) }, [])
  const old = (q.data ?? []).filter(d => d.enrollment_state === 'active' && d.is_device_owner && isOlder(d.app_version, latest?.code))
  const chosen = rows.filter(d => picked.includes(d.id)), ids = chosen.map(d => d.id)
  const apply = async () => {
    if (bulk.startsWith('policy:')) await run(() => db.update('devices', ids, { policy_id: bulk.slice(7) || null }), `Policy changed for ${ids.length} tablets`)
    else await run(async () => { const n = await db.rpc<number>('send_command', { p_devices: ids, p_type: bulk }); toast(`Sent to ${n} tablets`) }, '')
    setPicked([]); q.reload()
  }
  const label = bulk.startsWith('policy:') ? `Use policy "${policies.data?.find(p => p.id === bulk.slice(7))?.name ?? 'default'}"` : commandNames[bulk]
  return <><Head title="Tablets">{canManage && <button className="btn btn-main" onClick={() => setAdding(true)}><Plus size={18} />Add tablet</button>}</Head>
    {canManage && old.length > 0 && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[6px] bg-side px-4 py-3 text-white"><p><b className="font-semibold">{old.length} {old.length === 1 ? 'tablet has' : 'tablets have'} an older app.</b> Version {latest!.name} installs over the internet, without a cable. Tablets that are off get it later.</p><button className="btn text-ink" onClick={() => setUpdating(true)}>Update {old.length === 1 ? old[0].name : `all ${old.length}`}</button></div>}
    <div className="card"><div className="flex flex-wrap gap-2 border-b border-line p-3">
      <input className="field max-w-xs" aria-label="Search tablets" placeholder="Name, tag or employee" value={find} onChange={e => setFind(e.target.value)} />
      <div role="group" aria-label="Filter" className="flex flex-wrap gap-1.5">{Object.entries(filters).map(([k, [l, test]]) => { const n = (q.data ?? []).filter(test).length; return (n > 0 || k === 'all' || k === show) && <button key={k} type="button" aria-pressed={show === k} className={`chip ${show === k ? 'chip-on' : ''}`} onClick={() => setParams(k === 'all' ? {} : { show: k })}>{l}<span className="tabular-nums opacity-70">{n}</span></button> })}</div>
      {chosen.length > 0 && <select className="field w-auto border-brand" aria-label="Action for selected tablets" value="" onChange={e => setBulk(e.target.value)}><option value="">{chosen.length} selected: choose action</option>
        <optgroup label="Send">{['sync', 'update', 'lock', 'reboot'].map(c => <option key={c} value={c}>{commandNames[c]}</option>)}</optgroup><optgroup label="Set policy"><option value="policy:">Default policy</option>{policies.data?.map(p => <option key={p.id} value={'policy:' + p.id}>{p.name}</option>)}</optgroup></select>}
    </div><div className="overflow-x-auto"><Loaded q={{ ...q, data: q.data && rows }} empty={q.data?.length ? 'No tablet matches this search.' : 'No tablets yet. Add the first one to get its enrollment code.'}>{ds => <table className="tbl"><thead><tr>
      {canManage && <th className="w-10"><input type="checkbox" className="size-5 accent-brand" aria-label="Select all" checked={chosen.length === ds.length} onChange={e => setPicked(e.target.checked ? ds.map(d => d.id) : [])} /></th>}
      <th>Tablet</th><th>Status</th><th>People</th><th>Battery</th><th>Last report</th><th>Policy</th></tr></thead><tbody>{ds.map(d => <tr key={d.id} className="hover:bg-paper">
        {canManage && <td><input type="checkbox" className="size-5 accent-brand" aria-label={`Select ${d.name}`} checked={picked.includes(d.id)} onChange={e => setPicked(p => e.target.checked ? [...p, d.id] : p.filter(x => x !== d.id))} /></td>}
        <td><Link className="font-medium text-brand hover:underline" to={'/devices/' + d.id}>{d.name}</Link><span className="block text-sm whitespace-nowrap text-mute">{[d.asset_tag, d.model].filter(Boolean).join(', ')}</span></td><td><DeviceTag d={d} /> <LiveTag d={d} /></td><td title={d.staff.join(', ')}>{d.staff.length ? <><span className="whitespace-nowrap">{d.employee_name ?? <span className="text-mute">Not known who has it</span>}</span><span className="block text-sm whitespace-nowrap text-mute">{d.staff.length === 1 ? 'Only person' : `${d.staff.length} people share it`}</span></> : <span className="text-mute">Nobody</span>}</td>
        <td className="tabular-nums">{d.battery == null ? '-' : `${d.battery}%`}{d.charging && <span className="block text-sm text-mute">Charging</span>}</td><td className="whitespace-nowrap">{since(d.last_seen_at)}</td><td><PolicyTag d={d} /><span className="mt-1 block text-sm whitespace-nowrap text-mute">{d.policy_name}</span></td></tr>)}</tbody></table>}</Loaded></div></div>
    {adding && <AddDevice names={(q.data ?? []).map(d => d.name)} onClose={() => { setAdding(false); q.reload() }} />}
    {updating && <Confirm title={`Update ${old.length} ${old.length === 1 ? 'tablet' : 'tablets'} to ${latest!.name}?`} text="DeviceGuard closes for a moment on each tablet while it installs. Everything else keeps running." action="Update" onYes={() => run(async () => { const n = await db.rpc<number>('send_command', { p_devices: old.map(d => d.id), p_type: 'update' }); toast(`Update sent to ${n} tablets`) }, '')} onClose={() => setUpdating(false)} />}
    {bulk && <Confirm title={`${label}?`} text={`This affects ${chosen.length} tablets: ${chosen.slice(0, 6).map(d => d.name).join(', ')}${chosen.length > 6 ? ` and ${chosen.length - 6} more` : ''}.${bulk.startsWith('policy:') ? ' Try a new policy on one tablet first.' : ''}`} action="Yes, continue" onYes={apply} onClose={() => setBulk('')} />}
  </>
}
/** "Tab 04" after "Tab 01" to "Tab 03" */
const nextName = (names: string[]) => { const n = names.map(x => +(/^tab\D*(\d+)$/i.exec(x.trim())?.[1] ?? 0)); return 'Tab ' + String(Math.max(0, ...n) + 1).padStart(2, '0') }
function AddDevice({ names, onClose }: { names: string[]; onClose: () => void }) {
  const emps = useList<Employee>('employees', { eq: { active: true }, order: 'name' }, 0), [f, set] = useState({ name: nextName(names), asset_tag: '' }), [people, setPeople] = useState<string[]>([]), [made, setMade] = useState<{ id: string; name: string } | null>(null), [error, setError] = useState('')
  const save = async (e: FormEvent) => { e.preventDefault(); setError(''); try { const id = await db.insert('devices', { name: f.name.trim(), asset_tag: f.asset_tag.trim() || null }); setMade({ id, name: f.name }); if (people.length) await run(() => db.rpc('set_tablet_staff', { p_device: id, p_people: people }), '') } catch (x) { setError(explain(x)) } }
  if (made) return <CodeModal id={made.id} name={made.name} onClose={onClose} now />
  return <Modal title="Add tablet" onClose={onClose}><form className="space-y-4" onSubmit={save}>
    <Field label="Tablet name"><input className="field" required autoFocus value={f.name} onChange={e => set({ ...f, name: e.target.value })} /></Field>{names.some(n => n.trim().toLowerCase() === f.name.trim().toLowerCase()) && <p className="text-warn">Another tablet already has this name.</p>}
    <Field label="Asset tag (optional)"><input className="field" value={f.asset_tag} onChange={e => set({ ...f, asset_tag: e.target.value })} /></Field>
    <Pick label="People who share it" find="Find a name or ID" empty="No employees yet. You can add them later." items={(emps.data ?? []).map(e => ({ id: e.id, name: e.name, more: [e.code, e.department].filter(Boolean).join(', ') }))} value={people} onChange={setPeople} />
    {error && <p role="alert" className="text-bad">{error}</p>}<button className="btn btn-main w-full">Add and get code</button></form></Modal>
}
export function CodeModal({ id, name, onClose, now }: { id: string; name: string; onClose: () => void; now?: boolean }) {
  const [code, setCode] = useState(''), [error, setError] = useState('')
  const make = async () => { setError(''); try { setCode(await db.rpc<string>('issue_enrollment_code', { p_device: id })) } catch (e) { setError(explain(e)) } }
  const started = useRef(false)
  useEffect(() => { if (now && !started.current) { started.current = true; make() } }, [])
  return <Modal title={`Enroll ${name}`} onClose={onClose}>{code ? <><p>Type this code in the DeviceGuard app on the tablet:</p><p className="my-4 rounded-md bg-brand-soft py-4 text-center text-3xl font-semibold tracking-wider text-brand select-all">{code}</p><p className="text-mute">It works once, for 24 hours. It will not be shown again, but you can create a new one any time.</p></>
    : <><p className="mb-4 text-mute">Create a one-time code to connect this tablet. An older unused code for it stops working.</p>{error && <p role="alert" className="mb-3 text-bad">{error}</p>}<button className="btn btn-main w-full" onClick={make}>Create code</button></>}</Modal>
}
