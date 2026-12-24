import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Bell, Lock, MessageSquare, RefreshCw } from 'lucide-react'
import { db, type Alert, type Command, type Device, type DeviceEvent, type Zone } from '../api'
import MapView from '../MapView'
import { DeviceTag, Empty, LiveTag, Loaded, Modal, PolicyTag, Tablet3D, commandNames, eventNames, lean, quiet, reporting, run, since, useList, useMe } from '../ui'
import { toPins } from './MapPage'

const filters: [string, string, (d: Device) => boolean][] = [['all', 'All', () => true], ['online', 'Online', reporting], ['quiet', 'Not reporting', quiet], ['offline', 'Offline', d => d.enrollment_state === 'active' && !d.online], ['alerts', 'With alerts', d => d.open_alerts > 0]]
export default function Overview() {
  const devices = useList<Device>('device_overview', { order: 'name' }), zones = useList<Zone>('zones', { order: 'name' }, 60000), alerts = useList<Alert>('alerts', { isNull: 'resolved_at', order: 'created_at', desc: true, limit: 50 })
  const [show, setShow] = useState('all'), [picked, setPicked] = useState('')
  const all = devices.data ?? [], active = all.filter(d => d.enrollment_state === 'active'), online = active.filter(reporting).length, trouble = all.filter(d => d.open_alerts > 0).length
  const pins = useMemo(() => toPins(devices.data ?? []), [devices.data])
  const chosen = all.find(d => d.id === picked) ?? all.find(d => d.open_alerts > 0) ?? all.find(reporting) ?? all[0]
  const shown = all.filter(filters.find(f => f[0] === show)![2])
  // With several areas in use, the wall is divided by area
  const used = (zones.data ?? []).filter(z => all.some(d => d.zone_id === z.id)), groups: [string, Device[]][] = used.length > 1
    ? [...used.map(z => [z.name, shown.filter(d => d.zone_id === z.id)] as [string, Device[]]), ['No area', shown.filter(d => !used.some(z => z.id === d.zone_id))] as [string, Device[]]].filter(g => g[1].length) : [['', shown]]
  if (devices.data && !all.length) return <><h1 className="mb-4 text-3xl font-bold">No tablets connected yet</h1><div className="card"><Empty>Add a tablet to get its enrollment code.<br /><Link className="btn btn-main mt-4" to="/devices">Add the first tablet</Link></Empty></div></>
  return <>
    <section aria-label="All tablets" className="-mx-4 -mt-6 mb-5 bg-side text-white sm:-mx-6 lg:rounded-br-[44px]"><div className="grid gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_330px] lg:pr-8">
      <div className="min-w-0"><h1 className="text-3xl font-bold sm:text-4xl">{!devices.data ? 'Loading tablets' : `${online} of ${active.length} tablets online`}</h1><p className="mt-1 text-[#b9d1cc]">{devices.data && (trouble ? `${trouble} ${trouble === 1 ? 'needs' : 'need'} your attention.` : 'Nothing needs your attention.')}</p>
        <div role="group" aria-label="Filter tablets" className="mt-4 -ml-1 flex flex-wrap gap-1">{filters.filter(([k, , test]) => k !== 'quiet' || show === k || all.some(test)).map(([k, l, test]) => <button key={k} aria-pressed={show === k} className={`dark-chip ${show === k ? 'dark-chip-on' : ''}`} onClick={() => setShow(k)}>{l}<span className="tabular-nums opacity-75">{all.filter(test).length}</span></button>)}</div>
        <div className="mt-4 flex max-h-[600px] flex-wrap gap-x-12 gap-y-3 overflow-y-auto" {...lean}>{groups.map(([name, ds]) => <div key={name}>{name && <h2 className="mb-1 text-[#b9d1cc]">{name}</h2>}<ul className="-ml-1 flex flex-wrap gap-1">{ds.map(d => { const on = d.id === chosen?.id; return <li key={d.id}><button data-lean aria-pressed={on} title={`${d.name}, ${d.employee_name ?? 'unassigned'}`} className={`flex w-[84px] flex-col items-center gap-1.5 rounded-[6px] px-1 py-2.5 text-center ${on ? 'bg-white/15' : ''}`} onClick={() => setPicked(d.id)}><Tablet3D d={d} /><span className="w-full truncate font-medium">{d.name}</span><span className="-mt-1.5 w-full truncate text-sm text-[#b9d1cc]">{d.lost_since ? 'Lost' : d.enrollment_state !== 'active' ? 'Not enrolled' : quiet(d) ? 'Silent' : d.online ? `${d.battery ?? 0}%` : 'Offline'}</span></button></li> })}</ul></div>)}{devices.data && !shown.length && <p className="py-6 text-[#b9d1cc]">No tablets here.</p>}</div></div>
      {chosen && <div className="min-w-0"><Hero key={'h' + chosen.id} d={chosen} /><Inspector key={chosen.id} d={chosen} alerts={(alerts.data ?? []).filter(a => a.device_id === chosen.id)} area={zones.data?.find(z => z.id === chosen.zone_id)?.name} /></div>}
    </div></section>
    {devices.error && <p role="alert" className="mb-4 text-bad">{devices.error}</p>}
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <section className="card overflow-hidden"><div className="flex items-center justify-between gap-3 px-4 py-2"><h2 className="text-lg font-bold">Where they are</h2><Link to="/map" className="flex min-h-10 items-center text-brand hover:underline">Open map</Link></div><MapView pins={pins} areas={zones.data ?? undefined} selected={chosen?.id} onPick={setPicked} className="h-[460px] w-full bg-[#e6eae6]" /></section>
      <Activity devices={all} />
    </div>
  </>
}

/** The chosen tablet, large. It turns in when chosen, follows the pointer, and shows its back when tapped. */
function Hero({ d }: { d: Device }) {
  const [back, setBack] = useState(false), state = d.lost_since ? 'Lost' : d.enrollment_state !== 'active' ? 'Not enrolled' : quiet(d) ? 'Not reporting' : d.online ? 'Online' : 'Offline'
  return <div className="flex justify-center pt-1 pb-6" {...lean}><button data-lean aria-pressed={back} aria-label={`${d.name}: show ${back ? 'the screen' : 'device details'}`} className={`t3-spin rounded-[14px] ${back ? 't3-flip' : ''}`} onClick={() => setBack(!back)}>
    <Tablet3D d={d} flipped={<span className="flex h-full flex-col justify-center gap-1 px-5 text-left text-[#cfe0dc]">{[['Model', d.model], ['Android', d.android_version], ['App', d.app_version], ['Free storage', d.free_storage_mb && `${(d.free_storage_mb / 1024).toFixed(0)} GB`], ['Control', d.is_device_owner ? 'On' : 'Off']].map(([k, v]) => <span key={k} className="flex justify-between gap-3"><span className="opacity-70">{k}</span><span className="font-medium text-white">{v || '-'}</span></span>)}</span>}>
      <span className="flex h-full flex-col justify-between p-4 pb-5 text-left text-white"><span className="flex justify-between gap-2"><span className="truncate font-bold">{d.name}</span><span className={reporting(d) ? 'text-[#7fe0ca]' : 'text-[#ffc98a]'}>{state}</span></span><span className="flex items-end justify-between"><span className="text-5xl font-bold tracking-tight tabular-nums">{d.battery ?? 0}%</span><span className="pb-1 text-sm text-[#b9d1cc]">{since(d.last_seen_at)}</span></span></span>
    </Tablet3D></button></div>
}

function Inspector({ d, alerts, area }: { d: Device; alerts: Alert[]; area?: string }) {
  const { canManage } = useMe(), [busy, setBusy] = useState(''), [writing, setWriting] = useState(false), [text, setText] = useState('')
  const last = useList<Command>('device_commands', { eq: { device_id: d.id }, order: 'created_at', desc: true, limit: 1 }, 5000), active = d.enrollment_state === 'active'
  const send = async (type: string, payload = {}) => { setBusy(type); await run(() => db.rpc('send_command', { p_devices: [d.id], p_type: type, p_payload: payload }), `${commandNames[type]} sent to ${d.name}`); last.reload(); setBusy('') }
  const c = last.data?.[0], button = (type: string, Icon: typeof Bell, needOwner = false) => <button className="btn" disabled={!active || !!busy || (needOwner && !d.is_device_owner)} onClick={() => type === 'message' ? setWriting(true) : send(type)}><Icon size={17} />{commandNames[type]}</button>
  return <section aria-label={d.name} className="self-start rounded-[6px] bg-white p-4 text-ink"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate text-xl font-bold">{d.name}</h2><p className="truncate text-mute">{d.employee_name ?? 'Unassigned'}</p></div><span className="flex shrink-0 gap-1"><LiveTag d={d} /><DeviceTag d={d} /></span></div>
    {alerts.map(a => <p key={a.id} className="mt-3 rounded-[5px] bg-warn-soft px-3 py-2 text-warn">{a.message}</p>)}
    <dl className="my-4 grid grid-cols-2 gap-x-4 gap-y-3">{([['Battery', d.battery == null ? '-' : `${d.battery}%${d.charging ? ', charging' : ''}`], ['Last report', since(d.last_seen_at)], ['Area', area ?? 'No area'], ['Rules', <PolicyTag key="p" d={d} />]] as const).map(([k, v]) => <div key={k}><dt className="text-sm text-mute">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>
    {canManage && <div className="grid grid-cols-2 gap-2">{button('ring', Bell)}{button('message', MessageSquare)}{button('lock', Lock, true)}{button('sync', RefreshCw)}</div>}
    {c && <p aria-live="polite" className="mt-3 text-sm text-mute">{commandNames[c.type]}: {{ pending: 'waiting for the tablet', delivered: 'received by the tablet', applied: c.type === 'message' && c.result === 'Read' ? 'read' : 'done', failed: 'failed', expired: 'expired' }[c.status] ?? c.status}, {since(c.finished_at ?? c.created_at).toLowerCase()}</p>}
    <Link to={'/devices/' + d.id} className="btn btn-main mt-3 w-full">Open {d.name}<ArrowUpRight size={17} /></Link>
    {writing && <Modal title={`Message to ${d.name}`} onClose={() => setWriting(false)}><form onSubmit={e => { e.preventDefault(); send('message', { text: text.trim() }); setText(''); setWriting(false) }}><textarea className="field mb-4" aria-label="Message" rows={4} maxLength={500} required autoFocus value={text} onChange={e => setText(e.target.value)} /><button className="btn btn-main w-full" disabled={!text.trim()}>Send message</button></form></Modal>}
  </section>
}

function Activity({ devices }: { devices: Device[] }) {
  const q = useList<DeviceEvent>('device_events', { order: 'at', desc: true, limit: 14 }, 15000)
  return <section className="card flex flex-col self-start lg:max-h-[518px]"><h2 className="border-b border-line px-4 py-3 text-lg font-bold">Latest activity</h2><div className="overflow-y-auto"><Loaded q={q} empty="Nothing recorded yet.">{e => <ul>{e.map(x => <li key={x.id} className={`border-b border-line last:border-0 ${Date.now() - +new Date(x.at) < 8000 ? 'arrived' : ''}`}><Link to={'/devices/' + x.device_id} className="flex justify-between gap-3 px-4 py-2.5 hover:bg-paper"><span className="min-w-0"><b className="font-medium">{devices.find(d => d.id === x.device_id)?.name ?? 'Tablet'}</b><span className="block truncate text-mute">{eventNames[x.type] ?? x.type}{x.detail && `: ${x.detail}`}</span></span><span className="shrink-0 text-sm text-mute">{since(x.at)}</span></Link></li>)}</ul>}</Loaded></div></section>
}
