import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Device, Zone } from '../api'
import MapView, { type Pin } from '../MapView'
import { Head, LiveTag, Loaded, since, useList } from '../ui'

const old = (d: Device) => !d.online || !d.location_at || Date.now() - +new Date(d.location_at) > 3600_000
const noZones: Zone[] = []
export const toPins = (ds: Device[]): Pin[] => ds.filter(d => d.lat != null && d.enrollment_state !== 'pending').map(d => ({ id: d.id, lat: d.lat!, lng: d.lng!, title: d.name, text: `${d.employee_name ?? 'Unassigned'}, ${since(d.location_at)}, within ${Math.round(d.accuracy ?? 0)} m`, stale: old(d), radius: d.accuracy ?? 0, battery: d.battery, alert: d.open_alerts > 0 }))

export default function MapPage() {
  const [fast, setFast] = useState(false), q = useList<Device>('device_overview', { order: 'name' }, fast ? 5000 : 20000), zones = useList<Zone>('zones', {}, 60000), go = useNavigate(), [find, setFind] = useState('')
  useEffect(() => setFast(!!q.data?.some(d => d.live_now)), [q.data])
  const shown = useMemo(() => (q.data ?? []).filter(d => `${d.name} ${d.employee_name ?? ''}`.toLowerCase().includes(find.toLowerCase())), [q.data, find])
  const pins = useMemo(() => toPins(shown), [shown])
  return <><Head title="Map" sub="Green: reported in the last hour. Grey: older. The level is the battery, a dot means an alert." />
    <div className="card grid overflow-hidden lg:grid-cols-[1fr_300px]"><MapView pins={pins} areas={zones.data ?? noZones} onPick={id => go('/devices/' + id)} className="h-[55dvh] w-full bg-[#e6eae6] lg:h-[calc(100dvh-190px)]" />
      <div className="flex flex-col border-line lg:h-[calc(100dvh-190px)] lg:border-l"><div className="border-b border-line p-3"><input className="field" aria-label="Search" placeholder="Tablet or employee" value={find} onChange={e => setFind(e.target.value)} /></div>
        <div className="overflow-y-auto"><Loaded q={{ ...q, data: q.data && shown }} empty="No tablet found.">{ds => <ul>{ds.map(d => <li key={d.id}><button className="w-full border-b border-line px-4 py-2.5 text-left hover:bg-paper" onClick={() => go('/devices/' + d.id)}><span className="font-medium">{d.name}</span> <LiveTag d={d} /><span className="block text-sm text-mute">{d.employee_name ?? 'Unassigned'}, {d.location_at ? since(d.location_at) : 'no location yet'}</span></button></li>)}</ul>}</Loaded></div></div>
    </div></>
}
