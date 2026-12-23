import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { db, explain, type Device, type Zone } from '../api'
import MapView from '../MapView'
import { Check, Confirm, Field, Head, Loaded, Modal, run, useList, useMe } from '../ui'
import { toPins } from './MapPage'

type Draft = { id?: string; name: string; lat: number | null; lng: number | null; radius_m: number; lock_on_exit: boolean }
const size = (m: number) => m < 1000 ? `${m} m` : `${m / 1000} km`
export default function Areas() {
  const q = useList<Zone>('zones', { order: 'name' }), devices = useList<Device>('device_overview', { order: 'name' }), { canManage } = useMe(), [edit, setEdit] = useState<Draft | null>(null), [del, setDel] = useState<Zone | null>(null)
  const pins = useMemo(() => toPins(devices.data ?? []), [devices.data]), zones = useMemo(() => q.data ?? [], [q.data]), done = () => { setEdit(null); q.reload(); devices.reload() }
  return <><Head title="Areas" sub="You get an alert when a tablet leaves its area.">{canManage && <button className="btn btn-main" onClick={() => setEdit({ name: '', lat: null, lng: null, radius_m: 300, lock_on_exit: false })}><Plus size={18} />New area</button>}</Head>
    <div className="card overflow-hidden"><MapView pins={pins} areas={zones} className="h-[420px] w-full bg-[#e6eae6]" />
      <Loaded q={q} empty="No areas yet. Add your office first.">{zs => <ul>{zs.map(z => { const inIt = devices.data?.filter(d => d.zone_id === z.id) ?? []; return <li key={z.id} className="flex flex-wrap items-center justify-between gap-4 border-t border-line p-4"><div><h2 className="font-semibold">{z.name}</h2><p className="text-mute">Up to {size(z.radius_m)} from the centre{z.lock_on_exit && ', locks when it leaves'}</p><p className="mt-1">{inIt.length ? inIt.map(d => <Link key={d.id} className="mr-3 text-brand hover:underline" to={'/devices/' + d.id}>{d.name}</Link>) : 'No tablets use this area yet'}</p></div>
        {canManage && <div className="flex gap-2"><button className="btn btn-bad" onClick={() => setDel(z)}>Delete</button><button className="btn" onClick={() => setEdit(z)}>Edit</button></div>}</li> })}</ul>}</Loaded></div>
    <p className="mt-4 text-mute">A Wi-Fi-only tablet has no internet outside, so it cannot report that it left. Your phone then rings for "Offline" instead. The tablet itself still notices, and can lock itself: choose that when you edit the area.</p>
    {edit && <Editor z={edit} devices={devices.data ?? []} onClose={done} />}
    {del && <Confirm bad title={`Delete ${del.name}?`} text="Its tablets will have no area, and no exit alerts." action="Delete" onYes={async () => { await run(() => db.remove('zones', del.id), 'Area deleted'); q.reload(); devices.reload() }} onClose={() => setDel(null)} />}</>
}
function Editor({ z, devices, onClose }: { z: Draft; devices: Device[]; onClose: () => void }) {
  const [f, set] = useState<Draft>({ id: z.id, name: z.name, lat: z.lat, lng: z.lng, radius_m: z.radius_m, lock_on_exit: z.lock_on_exit }), [picked, setPicked] = useState(devices.filter(d => z.id && d.zone_id === z.id).map(d => d.id)), [error, setError] = useState('')
  const pins = useMemo(() => toPins(devices), [devices]), areas = useMemo(() => f.lat == null ? [] : [{ id: 'draft', name: f.name || 'New area', lat: f.lat, lng: f.lng!, radius_m: f.radius_m }], [f])
  const save = async () => {
    setError(''); if (!f.name.trim()) return setError('Give the area a name.'); if (f.lat == null) return setError('Tap the map to set the centre.')
    const row = { name: f.name.trim(), lat: f.lat, lng: f.lng, radius_m: f.radius_m, lock_on_exit: f.lock_on_exit }
    try {
      let id = f.id; if (id) await db.update('zones', [id], row); else { id = await db.insert('zones', row); set({ ...f, id }) }
      const add = picked.filter(x => devices.find(d => d.id === x)?.zone_id !== id), gone = devices.filter(d => d.zone_id === id && !picked.includes(d.id)).map(d => d.id)
      if (add.length) await db.update('devices', add, { zone_id: id }); if (gone.length) await db.update('devices', gone, { zone_id: null }); onClose()
    } catch (e) { setError(explain(e)) }
  }
  return <Modal wide title={z.id ? `Edit ${z.name}` : 'New area'} onClose={onClose}><div className="space-y-4"><Field label="Name"><input className="field" placeholder="Office" value={f.name} onChange={e => set({ ...f, name: e.target.value })} /></Field>
    <div><p className="mb-1 font-medium">Tap the map to set the centre</p><MapView pins={pins} areas={areas} onPick={id => { const d = devices.find(x => x.id === id); if (d?.lat != null) set(x => ({ ...x, lat: d.lat, lng: d.lng })) }} onMapClick={(lat, lng) => { setError(''); set(x => ({ ...x, lat, lng })) }} className="h-72 w-full rounded-md bg-[#e6eae6]" /></div>
    <Field label="Distance allowed from the centre" hint="Below 200 m, GPS errors indoors can cause false alerts."><select className="field" value={f.radius_m} onChange={e => set({ ...f, radius_m: +e.target.value })}>{[...new Set([100, 200, 300, 500, 1000, 2000, 5000, 10000, 25000, f.radius_m])].sort((a, b) => a - b).map(m => <option key={m} value={m}>{size(m)}</option>)}</select></Field>
    <fieldset><legend className="mb-1 font-medium">Tablets in this area</legend><div className="max-h-40 overflow-y-auto rounded-md border border-line px-3 py-1">{devices.filter(d => d.enrollment_state !== 'revoked').map(d => <label key={d.id} className="flex items-center gap-3 py-1.5"><input type="checkbox" className="size-5 accent-brand" checked={picked.includes(d.id)} onChange={e => setPicked(p => e.target.checked ? [...p, d.id] : p.filter(x => x !== d.id))} />{d.name}<span className="text-sm text-mute">{d.employee_name}{d.zone_id && d.zone_id !== z.id && ', now in another area'}</span></label>)}</div></fieldset>
    <Check label="Lock the tablet and sound an alarm when it leaves" hint="Works without internet. It shows the contact number from Settings, and unlocks when it is back inside or with the recovery PIN. Needs device control." value={f.lock_on_exit} onChange={lock_on_exit => set({ ...f, lock_on_exit })} />
    {error && <p role="alert" className="text-bad">{error}</p>}<button className="btn btn-main w-full" onClick={save}>Save area</button></div></Modal>
}
