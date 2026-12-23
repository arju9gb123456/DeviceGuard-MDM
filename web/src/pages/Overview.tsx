import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Alert, Device } from '../api'
import MapView from '../MapView'
import { Empty, Head, Loaded, since, useList } from '../ui'
import { toPins } from './MapPage'

export default function Overview() {
  const devices = useList<Device>('device_overview', { order: 'name' }), alerts = useList<Alert>('alerts', { isNull: 'resolved_at', order: 'created_at', desc: true, limit: 50 })
  const go = useNavigate(), all = devices.data ?? [], active = all.filter(d => d.enrollment_state === 'active')
  const pins = useMemo(() => toPins(devices.data ?? []), [devices.data])
  const name = (id: string) => all.find(d => d.id === id)?.name ?? 'Tablet'
  const stats: [string, number, string][] = [['Registered', all.length, '/devices'], ['Online', active.filter(d => d.online).length, '/devices?show=online'], ['Offline', active.filter(d => !d.online).length, '/devices?show=offline'], ['Need attention', all.filter(d => d.open_alerts > 0).length, '/devices?show=attention']]
  return <>
    <Head title="Overview" />
    <div className="card mb-5 grid grid-cols-2 overflow-hidden sm:grid-cols-4">{stats.map(([l, n, to], i) => <Link key={l} to={to} className={`border-line p-4 hover:bg-paper sm:border-l sm:first:border-l-0 ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t sm:border-t-0' : ''}`}><span className={`block text-3xl font-semibold tabular-nums ${i > 1 && n ? 'text-bad' : ''}`}>{devices.data ? n : '-'}</span><span className="text-mute">{l}</span></Link>)}</div>
    {devices.error && <p role="alert" className="mb-4 text-bad">{devices.error}</p>}
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <section className="card overflow-hidden"><h2 className="px-4 py-3 font-semibold">Last known locations</h2><MapView pins={pins} onPick={id => go('/devices/' + id)} className="h-[420px] w-full bg-[#e6eae6]" /></section>
      <section className="card self-start"><h2 className="border-b border-line px-4 py-3 font-semibold">Needs attention</h2>
        <Loaded q={alerts} empty="No open alerts.">{a => <ul>{a.map(x => <li key={x.id} className="border-b border-line last:border-0"><Link to={'/devices/' + x.device_id} className="block px-4 py-3 hover:bg-paper"><span className="flex justify-between gap-3"><b className="font-medium">{name(x.device_id)}</b><span className="text-sm text-mute">{since(x.created_at)}</span></span><span className="text-mute">{x.message}</span></Link></li>)}</ul>}</Loaded></section>
    </div>
    {devices.data && !all.length && <Empty>No tablets yet. <Link className="text-brand underline" to="/devices">Add the first tablet</Link></Empty>}
  </>
}
