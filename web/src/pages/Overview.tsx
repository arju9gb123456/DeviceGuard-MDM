import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Alert, Device } from '../api'
import MapView from '../MapView'
import { Empty, Head, Loaded, Slab, since, useList } from '../ui'
import { toPins } from './MapPage'

export default function Overview() {
  const devices = useList<Device>('device_overview', { order: 'name' }), alerts = useList<Alert>('alerts', { isNull: 'resolved_at', order: 'created_at', desc: true, limit: 50 })
  const go = useNavigate(), all = devices.data ?? [], active = all.filter(d => d.enrollment_state === 'active')
  const pins = useMemo(() => toPins(devices.data ?? []), [devices.data])
  const name = (id: string) => all.find(d => d.id === id)?.name ?? 'Tablet'
  const online = active.filter(d => d.online).length, trouble = all.filter(d => d.open_alerts > 0).length
  const legend: [string, string, string][] = [['bg-brand', `${online} online`, '?show=online'], ['bg-[#b9c3bf]', `${active.length - online} offline`, '?show=offline'], ['bg-amber', `${trouble} with alerts`, '?show=attention']]
  return <>
    <Head title={!devices.data ? 'Overview' : active.length ? `${online} of ${active.length} tablets online` : 'No tablets connected yet'} sub={devices.data && active.length ? (trouble ? `${trouble} ${trouble === 1 ? 'needs' : 'need'} your attention.` : 'Nothing needs your attention.') : undefined}>{active.length > 0 && <Link to="/map" className="btn">Open map</Link>}</Head>
    {all.length > 0 && <section aria-label="All tablets" className="card mb-5"><ul className="flex max-h-[360px] flex-wrap gap-x-2 gap-y-3 overflow-y-auto p-4">{all.map(d => <li key={d.id}><Link to={'/devices/' + d.id} title={`${d.name}, ${d.employee_name ?? 'unassigned'}`} className="flex w-[84px] flex-col items-center gap-1.5 rounded-[6px] px-1 py-2 text-center hover:bg-brand-soft"><Slab d={d} /><span className="w-full truncate font-medium">{d.name}</span><span className="-mt-1.5 w-full truncate text-sm text-mute">{d.lost_since ? 'Lost' : d.enrollment_state !== 'active' ? 'Not enrolled' : d.online ? `${d.battery ?? 0}%` : 'Offline'}</span></Link></li>)}</ul>
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-4 py-2">{legend.map(([c, l, to]) => <Link key={l} to={'/devices' + to} className="flex min-h-10 items-center gap-2 hover:underline"><span className={`size-3 rounded-full ${c}`} />{l}</Link>)}<span className="ml-auto hidden self-center text-mute sm:block">The filled part shows the battery</span></div></section>}
    {devices.error && <p role="alert" className="mb-4 text-bad">{devices.error}</p>}
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <section className="card overflow-hidden"><h2 className="px-4 py-3 text-lg font-bold">Last known locations</h2><MapView pins={pins} onPick={id => go('/devices/' + id)} className="h-[420px] w-full bg-[#e6eae6]" /></section>
      <section className="card self-start"><h2 className="border-b border-line px-4 py-3 text-lg font-bold">Needs attention</h2>
        <Loaded q={alerts} empty="No open alerts.">{a => <ul>{a.map(x => <li key={x.id} className="border-b border-line last:border-0"><Link to={'/devices/' + x.device_id} className="block px-4 py-3 hover:bg-paper"><span className="flex justify-between gap-3"><b className="font-medium">{name(x.device_id)}</b><span className="text-sm text-mute">{since(x.created_at)}</span></span><span className="text-mute">{x.message}</span></Link></li>)}</ul>}</Loaded></section>
    </div>
    {devices.data && !all.length && <Empty>No tablets yet. <Link className="text-brand underline" to="/devices">Add the first tablet</Link></Empty>}
  </>
}
