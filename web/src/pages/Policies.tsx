import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppWindow, CalendarClock, Download, Globe, MapPin, Pencil, Plus, Power, RotateCcw, Router, ShieldAlert, Usb, Wifi, type LucideIcon } from 'lucide-react'
import { db, explain, type Device, type Policy } from '../api'
import { Confirm, Head, Loaded, Modal, Tag, reporting, run, toast, useList, useMe } from '../ui'

/** The first app version that knows the power off rule */
const powerFrom = 121
type Rule = 'keep_wifi_on' | 'lock_wifi' | 'force_location' | 'block_power_off' | 'block_installs' | 'block_unknown_sources' | 'block_factory_reset' | 'block_usb_transfer' | 'block_date_time'
/** Each rule is one thing an employee can do. [rule, icon, what, while allowed, while blocked, question before blocking] */
const rules: [Rule, LucideIcon, string, string, string, string?][] = [
  ['block_power_off', Power, 'Switching the tablet off', 'The power menu opens.', 'The power menu stays closed. Quick settings are hidden too.', 'Try this on one tablet first. Holding the hardware keys for a forced restart cannot be blocked by any app, and an empty battery still switches the tablet off. The quick settings (brightness, Bluetooth) are hidden while this is blocked.'],
  ['keep_wifi_on', Wifi, 'Switching Wi-Fi off', 'Wi-Fi can be switched off.', 'Wi-Fi stays on. Airplane mode is off too.'],
  ['lock_wifi', Router, 'Changing the Wi-Fi network', 'Networks can be added and changed.', 'Networks cannot be added or changed.', 'If this Wi-Fi stops working or its password changes, the tablets cannot join another one until the waiting time in Settings has passed, or somebody enters the recovery PIN on each of them.'],
  ['force_location', MapPin, 'Switching location off', 'Location can be switched off.', 'Location stays on.'],
  ['block_installs', Download, 'Installing apps', 'New apps can be installed.', 'No new apps, also not from the Play Store.'],
  ['block_unknown_sources', ShieldAlert, 'Installing APK files', 'APK files can be installed.', 'Only the Play Store can install apps.'],
  ['block_factory_reset', RotateCcw, 'Factory reset', 'The tablet can be reset.', 'The tablet cannot be reset from its settings.'],
  ['block_usb_transfer', Usb, 'Copying files by USB', 'Files can be copied by cable.', 'No files over the cable.'],
  ['block_date_time', CalendarClock, 'Changing date and time', 'Date and time can be changed.', 'Date and time are fixed.'],
]
const neverBlocked = ['com.android.settings', 'com.samsung.android.dialer', 'com.sec.android.app.launcher', 'com.android.vending', 'com.google.android.gms']
const locks: [Policy['password_complexity'], string][] = [['none', 'Not required'], ['low', 'Any PIN or pattern'], ['medium', 'PIN without repeats'], ['high', '8 digits or password']]
const times: [number, string][] = [[0, 'Never'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min'], [1800, '30 min']]
const newPolicy = { app_mode: 'blocklist', packages: [], blocked_sites: [], lock_wifi: false, keep_wifi_on: false, block_power_off: false, block_installs: false, block_unknown_sources: true, block_factory_reset: false, block_usb_transfer: false, block_date_time: false, force_location: true, password_complexity: 'none', max_lock_seconds: 0 }

export default function Policies() {
  const q = useList<Policy>('device_policies', { order: 'name' }), devices = useList<Device>('device_overview', { order: 'name' }), { canManage } = useMe(), [open, setOpen] = useState(''), [adding, setAdding] = useState(false), [name, setName] = useState('')
  const all = q.data ?? [], p = all.find(x => x.id === open) ?? all.find(x => x.is_default) ?? all[0]
  const add = async () => { try { const id = await db.insert('device_policies', { ...newPolicy, name: name.trim() }); setAdding(false); await q.reload(); if (typeof id === 'string') setOpen(id) } catch (e) { toast(explain(e), true) } }
  return <><Head title="Policies" sub="One tap blocks or allows something on every tablet that uses the policy. It is saved at once.">{canManage && <button className="btn" onClick={() => { setName(''); setAdding(true) }}><Plus size={18} />New policy</button>}</Head>
    {all.length > 1 && <div role="group" aria-label="Policy" className="mb-5 flex flex-wrap gap-2">{all.map(x => <button key={x.id} aria-pressed={x.id === p?.id} className={`chip ${x.id === p?.id ? 'chip-on' : ''}`} onClick={() => setOpen(x.id)}>{x.name}<span className="tabular-nums opacity-70">{devices.data?.filter(d => d.policy_id === x.id && d.enrollment_state === 'active').length ?? 0}</span></button>)}</div>}
    {!p ? <div className="card"><Loaded q={q} empty="No policies.">{() => null}</Loaded></div> : <Rules key={p.id} saved={p} devices={devices.data ?? []} reload={async () => { await q.reload(); devices.reload() }} canManage={canManage} />}
    {adding && <Modal title="New policy" onClose={() => setAdding(false)}><form onSubmit={e => { e.preventDefault(); add() }}><input className="field mb-1" aria-label="Name" placeholder="Delivery team" required maxLength={60} autoFocus value={name} onChange={e => setName(e.target.value)} /><p className="mb-4 text-sm text-mute">Choose which tablets use it on the tablet's own page.</p><button className="btn btn-main w-full" disabled={!name.trim()}>Create policy</button></form></Modal>}</>
}

function Rules({ saved, devices, reload, canManage }: { saved: Policy; devices: Device[]; reload: () => Promise<void>; canManage: boolean }) {
  // What was tapped shows at once; saves run one after another, so quick taps never overwrite each other
  const [p, setP] = useState(saved), latest = useRef(saved), waiting = useRef(0), queue = useRef(Promise.resolve())
  useEffect(() => { if (!waiting.current) { latest.current = saved; setP(saved) } }, [saved])
  const save = (patch: Partial<Policy> | ((now: Policy) => Partial<Policy>), done: string) => {
    const change = typeof patch === 'function' ? patch(latest.current) : patch
    latest.current = { ...latest.current, ...change }; setP(latest.current); waiting.current++
    queue.current = queue.current.then(async () => { try { await db.update('device_policies', [p.id], change); toast(done) } catch (e) { toast(explain(e), true) } finally { if (!--waiting.current) await reload() } })
  }
  const [find, setFind] = useState(''), [only, setOnly] = useState(false), [site, setSite] = useState(''), [ask, setAsk] = useState<{ title: string; text: string; action: string; bad?: boolean; yes: () => unknown } | null>(null), [naming, setNaming] = useState<string | null>(null)
  const reported = useList<{ apps: { p: string; n: string }[] }>('device_apps', {}, 0), list = p.app_mode === 'allowlist'
  const apps = useMemo(() => { const m = new Map<string, string>(); saved.packages.forEach(x => m.set(x, x)); reported.data?.forEach(r => r.apps.forEach(a => m.set(a.p, a.n))); return [...m].sort((a, b) => a[1].localeCompare(b[1])) }, [reported.data, saved.packages])
  const blocked = (k: string) => !neverBlocked.includes(k) && list !== p.packages.includes(k), typed = find.trim()
  const shown = apps.filter(([k, n]) => (n + ' ' + k).toLowerCase().includes(typed.toLowerCase()) && (!only || blocked(k))), custom = /^[a-zA-Z]\w*(\.\w+)+$/.test(typed) && !apps.some(([k]) => k === typed)
  const put = (k: string, listed: boolean, done: string) => save(now => ({ packages: listed ? [...new Set([...now.packages, k])] : now.packages.filter(x => x !== k) }), done)
  const setApp = (k: string, n: string, block: boolean) => list && block && p.packages.length === 1 ? toast('At least one app must stay allowed.', true) : put(k, block !== list, `${n} ${block ? 'blocked' : 'allowed'}`)
  const addSite = () => {
    const s = site.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '')
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(s)) return toast('Write the address like youtube.com.', true)
    save(now => ({ blocked_sites: [...new Set([...now.blocked_sites, s])] }), `${s} blocked`); setSite('')
  }
  const used = devices.filter(d => d.policy_id === p.id && d.enrollment_state === 'active'), ok = used.filter(d => d.is_device_owner && d.policy_version === d.policy_target_version && d.policy_state === 'applied').length, away = used.filter(d => d.is_device_owner && !reporting(d) && d.policy_version !== d.policy_target_version).length, none = used.filter(d => !d.is_device_owner), old = used.filter(d => +(d.app_version?.split('.')[2] ?? 0) < powerFrom).length
  return <><section className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-[6px] bg-side px-5 py-4 text-white"><div><h2 className="flex flex-wrap items-center gap-2 text-2xl font-bold">{p.name}{canManage && <button className="grid size-10 place-items-center rounded-[5px] text-[#b9d1cc] hover:bg-white/10" aria-label={`Rename ${p.name}`} onClick={() => setNaming(p.name)}><Pencil size={17} /></button>}{p.is_default && <Tag tone="good">Default</Tag>}</h2>
      <p className="text-[#b9d1cc]">Applied on {ok} of {used.length} tablets.{away > 0 && ` ${away} get it when they reconnect.`}{none.length > 0 && ` No device control: ${none.slice(0, 3).map(d => d.name).join(', ')}${none.length > 3 ? ` and ${none.length - 3} more` : ''}.`}</p></div>
      {canManage && !p.is_default && <div className="flex gap-2"><button className="btn text-ink" onClick={() => setAsk({ title: `Make ${p.name} the default?`, text: 'Every tablet without its own policy will switch to it.', action: 'Make default', yes: async () => { await run(() => db.rpc('set_default_policy', { p_policy: p.id }), 'Saved'); await reload() } })}>Make default</button><button className="btn btn-bad" onClick={() => setAsk({ title: `Delete ${p.name}?`, text: 'Tablets that use it move to the default policy.', action: 'Delete', bad: true, yes: async () => { await run(() => db.remove('device_policies', p.id), 'Deleted'); await reload() } })}>Delete</button></div>}</section>
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
      <section className="card"><Title>Tablet settings</Title><ul>{rules.map(([k, Icon, what, free, shut, warn]) => { const on = !!p[k], go = () => save({ [k]: !on }, `${what}: ${on ? 'allowed' : 'blocked'}`); return <Row key={k} icon={<Icon size={19} />} name={what} note={(on ? shut : free) + (k === 'block_power_off' && old ? ` ${old} ${old === 1 ? 'tablet needs' : 'tablets need'} "Update app" first.` : '')} on={on} can={canManage} act={() => !on && warn ? setAsk({ title: `Block "${what.toLowerCase()}"?`, text: warn, action: 'Block', bad: true, yes: async () => go() }) : go()} /> })}</ul>
        <div className="grid gap-4 border-t border-line p-4"><Pick label="Screen lock" options={locks} value={p.password_complexity} can={canManage} set={v => save({ password_complexity: v }, 'Screen lock saved')} /><Pick label="Lock by itself after" options={times} value={p.max_lock_seconds} can={canManage} set={v => save({ max_lock_seconds: v }, 'Saved')} /></div></section>
      <div className="grid grid-cols-1 gap-5">
        <section className="card"><Title right={<button className={`chip min-h-9 ${only ? 'chip-on' : ''}`} aria-pressed={only} onClick={() => setOnly(!only)}>Blocked<span className="tabular-nums opacity-70">{apps.filter(([k]) => blocked(k)).length}</span></button>}>Apps</Title>
          <div className="p-3"><input className="field" aria-label="Find an app" placeholder="Find an app" value={find} onChange={e => setFind(e.target.value)} /></div>
          <ul className="max-h-[460px] overflow-y-auto border-t border-line">{custom && canManage && <Row icon={<AppWindow size={19} />} name={typed} note="Not installed on any tablet yet" on={list !== p.packages.includes(typed)} can act={() => { setApp(typed, typed, list === p.packages.includes(typed)); setFind('') }} />}{shown.map(([k, n]) => neverBlocked.includes(k) ? <Row key={k} icon={<AppWindow size={19} />} name={n} note="Always allowed, the tablet needs it" on={false} can={false} act={() => {}} /> : <Row key={k} icon={<AppWindow size={19} />} name={n} note={n === k ? '' : k} on={blocked(k)} can={canManage} act={() => setApp(k, n, !blocked(k))} />)}{!shown.length && !custom && <li className="p-4 text-mute">{only && !typed ? 'No app is blocked.' : 'No app found. For an app that is not installed yet, type its package name, like com.example.game.'}</li>}</ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"><p className="max-w-sm text-sm text-mute">{list ? 'Every app is blocked unless you allow it, also apps installed later.' : 'Every app works unless you block it.'}</p>{canManage && <button className="btn" onClick={() => { const keep = apps.map(([k]) => k).filter(k => !blocked(k)); setAsk(list ? { title: 'Allow apps unless blocked?', text: 'What is blocked now stays blocked. Apps installed later will work.', action: 'Switch', yes: async () => save({ app_mode: 'blocklist', packages: apps.map(([k]) => k).filter(blocked) }, 'Switched') } : { title: 'Block every app unless allowed?', text: `The ${keep.length} apps that work now stay allowed. Anything installed later is blocked until you allow it.`, action: 'Switch', yes: async () => save({ app_mode: 'allowlist', packages: keep.length ? keep : ['com.android.settings'] }, 'Switched') }) }}>{list ? 'Allow new apps' : 'Block new apps too'}</button>}</div></section>
        <section className="card"><Title>Websites</Title>{canManage && <form className="flex gap-2 p-3" onSubmit={e => { e.preventDefault(); addSite() }}><input className="field" aria-label="Website to block" placeholder="youtube.com" value={site} onChange={e => setSite(e.target.value)} /><button className="btn btn-bad" disabled={!site.trim()}>Block</button></form>}
          <ul className="border-t border-line">{p.blocked_sites.map(s => <Row key={s} icon={<Globe size={19} />} name={s} note="" on can={canManage} act={() => save(now => ({ blocked_sites: now.blocked_sites.filter(x => x !== s) }), `${s} allowed`)} />)}{!p.blocked_sites.length && <li className="px-4 py-3 text-mute">No website is blocked.</li>}</ul><p className="border-t border-line px-4 py-3 text-sm text-mute">Works in Chrome and Edge. Block other browsers, such as Samsung Internet, as apps.</p></section>
      </div>
    </div>
    {ask && <Confirm title={ask.title} text={ask.text} action={ask.action} bad={ask.bad} onYes={async () => { await ask.yes() }} onClose={() => setAsk(null)} />}
    {naming !== null && <Modal title="Rename policy" onClose={() => setNaming(null)}><form onSubmit={e => { e.preventDefault(); save({ name: naming.trim() }, 'Name saved'); setNaming(null) }}><input className="field mb-4" aria-label="Policy name" required maxLength={60} autoFocus value={naming} onChange={e => setNaming(e.target.value)} /><button className="btn btn-main w-full" disabled={!naming.trim()}>Save name</button></form></Modal>}</>
}
const Title = ({ children, right }: { children: ReactNode; right?: ReactNode }) => <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line px-4 py-2"><h2 className="text-lg font-bold">{children}</h2>{right}</div>
/** Red edge and word: blocked. The button always says what it will do. */
function Row({ icon, name, note, on, can, act }: { icon: ReactNode; name: string; note: string; on: boolean; can: boolean; act: () => void }) {
  return <li className={`flex min-h-16 items-center gap-3 border-b border-l-4 border-b-line px-3 py-2 transition-colors last:border-b-0 ${on ? 'border-l-bad bg-[#fdf6f3]' : 'border-l-transparent'}`}><span className={`shrink-0 ${on ? 'text-bad' : 'text-brand'}`}>{icon}</span>
    <span className="min-w-0 flex-1"><span className="block font-medium">{name}</span><span className="block text-sm break-words text-mute">{on && <b className="font-medium text-bad">Blocked{note && '. '}</b>}{note}</span></span>
    {can && <button className={`btn w-24 shrink-0 ${on ? '' : 'btn-bad'}`} onClick={act}>{on ? 'Unblock' : 'Block'}<span className="sr-only"> {name}</span></button>}</li>
}
const Pick = <T extends string | number>({ label, options, value, can, set }: { label: string; options: [T, string][]; value: T; can: boolean; set: (v: T) => void }) => <div role="group" aria-label={label}><p className="mb-1.5 font-medium">{label}</p><div className="flex flex-wrap gap-1.5">{options.map(([v, l]) => <button key={v} aria-pressed={v === value} disabled={!can} className={`chip ${v === value ? 'chip-on' : ''}`} onClick={() => v !== value && set(v)}>{l}</button>)}</div></div>
