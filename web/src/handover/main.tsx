import { StrictMode, useEffect, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createClient } from '@supabase/supabase-js'
import { ArrowLeft, ArrowRight, Camera, Check, CircleCheck, LogOut, Plus, RefreshCw, ShieldAlert, TabletSmartphone, Trash2, TriangleAlert, UserRound } from 'lucide-react'
import '@fontsource-variable/public-sans'
import './handover.css'
import CameraView from './Camera'
import { useSpot, type Spot } from './place'
import Stage from './Stage'
import { words as t } from './words'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined, pub = import.meta.env.VITE_SUPABASE_KEY as string | undefined
const demo = new URLSearchParams(location.search).has('demo') || !url || !pub, sample = demo && !new URLSearchParams(location.search).has('gps')
// A request that hangs on a slow connection ends after 45 seconds, so that the button can be pressed again
const limited: typeof fetch = (u, o) => { const c = new AbortController(), id = setTimeout(() => c.abort(), 45e3); return fetch(u, { ...o, signal: c.signal }).finally(() => clearTimeout(id)) }
const sb = demo ? null : createClient(url!, pub!, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: limited } })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function rpc<T>(name: string, args: object): Promise<T> { const { data, error } = await sb!.rpc(name, args); if (error) throw new Error(error.message); return data as T }

type Person = { id: string; name: string; code: string; phone: boolean; pin?: boolean }
type Me = { name: string; code: string; phone: string; tablets: { id: string; name: string; mine: boolean; holder: string | null; people: Person[] }[] }
const demoPeople = (...p: string[]): Person[] => p.map((x, i) => ({ id: x.slice(0, 3), code: x.slice(0, 3), name: x.slice(4), pin: true, phone: i === 0 }))
const demoMe = (): Me => ({ name: 'Karan Mehta', code: 'E05', phone: '9000000005', tablets: [{ id: 'd3', name: 'Tab 04', mine: false, holder: 'Neha Joshi', people: demoPeople('E04 Neha Joshi', 'E07 Aman Tiwari', 'E10 Meera Nair') }, { id: 'd4', name: 'Tab 05', mine: true, holder: 'Karan Mehta', people: demoPeople('E01 Ravi Verma', 'E06 Pooja Sahu', 'E08 Divya Rao') }] })
const parts = ['charger', 'cable', 'cover', 'pen'] as const, conditions = ['good', 'marks', 'damaged'] as const
const blank = { device_id: '', from_phone: '', to: '', to_phone: '', condition: '' as '' | typeof conditions[number], accessories: {} as Record<string, boolean>, battery: null as number | null, remarks: '' }
type Form = typeof blank
/** Photo 0 is the front, 1 the back, 2 the person taking the tablet, 3 to 5 are extra. Kept with the form, because some phones restart the page after using the camera. */
type Draft = { who: string; f: Form; photos: (string | null)[]; spots: (Spot | null)[]; step: number }
const fresh = (who = ''): Draft => ({ who, f: blank, photos: [null, null, null], spots: [null, null, null], step: 0 })
// localStorage, because the sign-in and the form must survive when Android closes the browser. Everything goes after two hours without use.
const names = ['handover_token', 'handover2', 'handover_at'], idle = 2 * 3600e3
const keep = (k: string, v: string | null) => { try { if (v === null) return localStorage.removeItem(k); localStorage.setItem('handover_at', String(Date.now())); localStorage.setItem(k, v) } catch { /* full or blocked: the page still works */ } }
const kept = (k: string) => { try { if (Date.now() - Number(localStorage.getItem('handover_at')) > idle) names.forEach(n => localStorage.removeItem(n)); return localStorage.getItem(k) } catch { return null } }
const load = (): Draft => { try { const d = JSON.parse(kept('handover2')!) as Draft; return d?.spots ? d : fresh() } catch { return fresh() } }
const phoneOk = (p: string) => /^[+0-9 -]{10,20}$/.test(p.trim()) && p.replace(/\D/g, '').length >= 10

/** The tablet that is with them, or their only one */
const first = (ts: Me['tablets']) => (ts.length === 1 ? ts[0] : ts.filter(x => x.mine).length === 1 ? ts.find(x => x.mine) : null)?.id ?? ''
const lean = { onPointerMove: (e: PointerEvent<HTMLElement>) => { if (e.pointerType !== 'mouse') return; const r = e.currentTarget.getBoundingClientRect(), s = e.currentTarget.style; s.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 16 + 'deg'); s.setProperty('--rx', -((e.clientY - r.top) / r.height - .5) * 16 + 'deg') }, onPointerLeave: (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.removeProperty('--ry'); e.currentTarget.style.removeProperty('--rx') } }

function App() {
  const [token, setToken] = useState(() => kept('handover_token')), [me, setMe] = useState<Me | null>(null), [offline, setOffline] = useState(false), [note, setNote] = useState(''), [draft, setDraft] = useState(load), { f, photos, spots, step } = draft
  const [error, setError] = useState(''), [side, setSide] = useState<'front' | 'back'>('front'), [agree, setAgree] = useState(false), [busy, setBusy] = useState(false), [camera, setCamera] = useState(-1), [done, setDone] = useState<{ no: number; tablet: string; to: string } | null>(null), [find, setFind] = useState(''), [pin, setPin] = useState('')
  const ticket = useRef<{ id: string; ticket: string; sent: number[] } | null>(null), top = useRef<HTMLHeadingElement>(null)
  const leave = (why = '') => { if (token && !demo && !why) rpc('handover_logout', { p_token: token }).catch(() => {}); keep('handover_token', null); setToken(null); setMe(null); setNote(why); setDone(null); setAgree(false); setPin(''); ticket.current = null; if (!why) setDraft(fresh()) }
  const open = async (tk = token) => {
    if (!tk) return
    setOffline(false)
    try {
      const m = demo ? demoMe() : await rpc<Me>('handover_me', { p_token: tk })
      setMe(m)
      // A draft belongs to one employee and to a tablet that is still theirs
      setDraft(d => { const mine = d.who === m.code ? d : fresh(m.code); return m.tablets.some(x => x.id === mine.f.device_id) ? mine : { ...mine, step: 0, f: { ...mine.f, to: '', to_phone: '', device_id: first(m.tablets) } } })
    } catch (e) { if (String(e).includes('signed_out')) leave(t.signedOut); else setOffline(true) }
  }
  useEffect(() => { open() }, [])
  useEffect(() => { if (!done) keep('handover2', JSON.stringify(draft)) }, [draft, done])
  // Any change after a failed send starts a new entry, so the record always matches what is on the screen
  const change = (d: Partial<Draft>) => { setDraft(x => ({ ...x, ...d })); setError(''); if (d.f || d.photos) ticket.current = null }
  const set = (p: Partial<Form>) => change({ f: { ...f, ...p } }), tablet = me?.tablets.find(x => x.id === f.device_id), people = tablet?.people ?? [], taker = people.find(x => x.id === f.to), /* a server that has the PIN step says who has a PIN */ asksPin = taker?.pin !== undefined, place = useSpot(!!me && step === 1 && !done, sample)
  const check = (s: number): string => {
    if (s === 0) return !tablet ? t.needTablet : !me!.phone && !phoneOk(f.from_phone) ? t.badPhone : !taker ? t.needTo : taker.pin === false ? t.noPin(taker.name) : !taker.phone && !phoneOk(f.to_phone) ? t.badPhone : ''
    if (s === 1) return [0, 1, 2].every(i => photos[i] && spots[i]) ? '' : t.needPhotos
    if (s === 2) return !f.condition ? t.needCondition : parts.some(a => typeof f.accessories[a] !== 'boolean') ? t.needAccessories : f.battery === null ? t.needBattery : f.remarks.trim().length < 2 ? t.needRemarks : ''
    return !agree ? t.needAgree : !asksPin || /^\d{6,12}$/.test(pin) ? '' : t.needPin(taker!.name)
  }
  const go = (s: number) => { setPin(''); setDraft(x => ({ ...x, step: s })); setError(''); setSide('front'); requestAnimationFrame(() => { top.current?.focus({ preventScroll: true }); top.current?.closest('main')?.scrollTo(0, 0); scrollTo(0, 0) }) }
  const next = () => { const e = check(step); if (e) return setError(e); go(step + 1) }
  const put = (i: number, p: string, s: Spot) => { const n = [...photos], m = [...spots]; n[i] = p; m[i] = s; change({ photos: n, spots: m }); if (i < 2) setSide(i === 1 || !n[1] ? 'back' : 'front') }
  const send = async () => {
    for (const s of [0, 1, 2, 3]) { const e = check(s); if (e) { if (s < 3) go(s); return setError(e) } }
    setBusy(true); setError('')
    try {
      let no = 42
      if (demo) await wait(1200); else {
        const tk = ticket.current ??= { ...(await rpc<{ id: string; ticket: string }>('start_handover', { p_token: token, p: { ...f, spots: spots.filter((_, i) => photos[i]) } })), sent: [] }
        const yes = !asksPin ? { ok: true } : await rpc<{ ok?: boolean; error?: string }>('accept_handover', { p_id: tk.id, p_ticket: tk.ticket, p_pin: pin })
        if (!yes.ok) { setPin(''); setBusy(false); return setError(yes.error === 'locked' ? t.pinLocked(taker!.name) : yes.error === 'no_pin' ? t.noPin(taker!.name) : t.wrongPin(taker!.name)) }
        const list = photos.filter(Boolean) as string[]
        await Promise.all(list.map(async (p, i) => {
          if (tk.sent.includes(i)) return
          const { error } = await sb!.storage.from('handovers').upload(`${tk.id}/${tk.ticket}/${i + 1}.jpg`, await (await fetch(p)).blob(), { contentType: 'image/jpeg' })
          if (error && !/exists/i.test(error.message)) throw error
          tk.sent.push(i)
        }))
        no = await rpc<number>('finish_handover', { p_id: tk.id, p_ticket: tk.ticket })
      }
      keep('handover2', null); setPin(''); setDone({ no, tablet: tablet!.name, to: taker!.name }); setSide('front'); scrollTo(0, 0)
    } catch (e) {
      const m = String((e as Error).message ?? e)
      if (m.includes('signed_out')) return setBusy(false), leave(t.signedOut)
      if (m.includes('not_accepted')) return location.reload() // the page was open since before the PIN step; the entry stays on the phone
      if (/bad_link|photos_missing|holder_changed/.test(m)) ticket.current = null // the next try sends everything again
      setError(!navigator.onLine || /fetch|network|abort/i.test(m) ? t.offline : m.includes('too_many') ? t.busy : m.includes('holder_changed') ? t.moved : /not_your_tablet|missing_taker/.test(m) ? t.gone : m.includes('missing_phone') ? t.badPhone : t.failed)
    }
    setBusy(false)
  }
  const again = () => { ticket.current = null; setDone(null); setAgree(false); setPin(''); setDraft(fresh(me!.code)); setSide('front'); setMe(null); open() }

  const at = done ? 1 : [-1, -.45, .1, .55][step] ?? -1
  const phone = (k: 'from_phone' | 'to_phone') => <label className="mt-3 block"><span className="font-medium">{t.phone}</span><input className="in" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={f[k]} onChange={e => set({ [k]: e.target.value })} /></label>
  const hits = people.filter(p => `${p.name} ${p.code}`.toLowerCase().includes(find.trim().toLowerCase()))
  const slot = (i: number, label: string, help?: string) => <div key={i} className="min-w-0"><button type="button" {...lean} aria-label={`${label}: ${photos[i] ? t.again : t.tap}`} onClick={() => { setError(''); setCamera(i) }} className={`lean relative block aspect-[3/2] w-full overflow-hidden rounded-xl border-2 ${photos[i] ? 'border-teal' : 'border-dashed border-[#8fa39d] bg-[#f4f7f5]'}`} onPointerEnter={() => i < 2 && setSide(i ? 'back' : 'front')}>
      {photos[i] ? <img src={photos[i]!} alt={label} className="size-full object-cover" /> : <span className="grid size-full place-content-center justify-items-center gap-1 p-2 text-center text-teal">{i === 2 ? <UserRound size={36} strokeWidth={1.6} /> : i < 2 ? <Camera size={34} strokeWidth={1.6} /> : <Plus size={30} />}<b className="font-bold">{i < 3 ? t.tap : label}</b>{help && <span className="text-[15px] leading-tight text-mute">{help}</span>}</span>}</button>
    <div className="mt-1 flex min-h-10 items-center justify-between gap-2"><span className="leading-tight font-medium">{i < 3 || photos[i] ? label : ''}</span>{photos[i] && (i < 3 ? <span className="flex shrink-0 items-center gap-1 text-teal"><Check size={18} />{t.again}</span> : <button className="flex min-h-10 items-center gap-1 text-bad" onClick={() => change({ photos: photos.filter((_, n) => n !== i), spots: spots.filter((_, n) => n !== i) })}><Trash2 size={16} />{t.remove}</button>)}</div></div>
  const row = (k: string, v: ReactNode, s: number) => <div className="flex items-start justify-between gap-3 border-b border-line py-2.5"><div className="min-w-0"><dt className="text-[15px] text-mute">{k}</dt><dd className="font-medium break-words">{v}</dd></div><button className="min-h-10 shrink-0 px-2 text-teal underline" onClick={() => go(s)}>{t.edit}<span className="sr-only"> {k}</span></button></div>
  const extras = photos.length - 3

  if (token && !me) return <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-8 text-center text-xl text-white">{offline ? <><ShieldAlert size={44} className="text-amber" /><p className="max-w-sm">{t.offline}</p><button className="go" onClick={() => open()}><RefreshCw size={20} />{t.retry}</button></> : <p>{t.loading}</p>}</main>
  return <div className="lg:grid lg:h-dvh lg:grid-cols-[1.05fr_1fr]">
    <header className="relative h-[274px] sm:h-[324px] lg:h-dvh"><div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between py-2 pr-2 pl-4 lg:px-6 lg:pt-4"><h1 className="flex items-center gap-2.5 text-white"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-9 rounded-lg ring-1 ring-white/25 lg:size-11" /><span className="leading-tight"><b className="block text-lg leading-5 font-bold lg:text-2xl lg:leading-7">DeviceGuard</b><span className="block text-sm leading-4 text-white/80 lg:text-base lg:leading-5">{t.title}</span></span></h1>{me && <button className="grid min-h-11 min-w-11 place-items-center rounded-lg text-white hover:bg-white/10" aria-label={t.logout} title={t.logout} onClick={() => leave()}><LogOut size={20} /></button>}</div>
      <Stage at={at} side={side} tablet={done?.tablet ?? tablet?.name ?? ''} battery={f.battery} front={photos[0] ?? undefined} back={photos[1] ?? undefined} from={me?.name ?? ''} to={done?.to ?? taker?.name ?? ''} face={photos[2] ?? undefined} done={!!done} /></header>
    <main className="relative z-10 min-h-[calc(100dvh-274px)] bg-white px-4 pt-5 pb-10 sm:px-8 lg:h-dvh lg:overflow-y-auto lg:pt-8"><div className="mx-auto max-w-xl">
      {demo && <p className="mb-4 rounded-lg bg-[#f8efd9] px-3 py-2 text-[#7a5108]">{t.demo}</p>}
      {!me ? <Login note={note} done={tk => { keep('handover_token', tk); setToken(tk); setNote(''); open(tk) }} /> : done ? <section className="py-6" aria-live="polite"><CircleCheck size={56} className="text-teal" /><h2 className="mt-3 text-3xl font-bold">{t.done}</h2><p className="mt-2 text-xl">{done.tablet}. {t.now} <b>{done.to}</b></p><p className="mt-6 text-mute">{t.number}</p><p className="text-6xl font-bold text-teal tabular-nums">{done.no}</p><p className="mt-2">{new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p><p className="mt-4 text-mute">{t.keep}</p><div className="mt-6 flex flex-wrap gap-3">{me.tablets.length > 1 && <button className="go" onClick={again}>{t.another}</button>}<button className={me.tablets.length > 1 ? 'plain' : 'go'} onClick={() => leave()}>{t.logout}</button></div></section> : !me.tablets.length ? <section className="py-8"><TabletSmartphone size={52} strokeWidth={1.5} className="text-teal" /><h2 className="mt-3 text-3xl font-bold">{t.noTablet}</h2><p className="mt-2 text-lg text-mute">{t.noTabletHelp}</p><p className="mt-4 font-medium">{me.name}, ID {me.code}</p><button className="go mt-6" onClick={() => { setMe(null); open() }}><RefreshCw size={19} />{t.refresh}</button></section> : <>
        <ol className="mb-5 grid grid-cols-4 gap-1.5" aria-label={t.title}>{t.steps.map((s, i) => <li key={s}><button className={`w-full rounded text-left text-[15px] leading-tight ${i === step ? 'font-bold text-teal' : 'text-mute'}`} aria-current={i === step ? 'step' : undefined} disabled={i > step} style={{ cursor: i > step ? 'default' : 'pointer' }} onClick={() => go(i)}><span className={`mb-1.5 block h-1.5 rounded-full ${i <= step ? 'bg-teal' : 'bg-line'}`} />{s}</button></li>)}</ol>
        <h2 ref={top} tabIndex={-1} className="mb-1 text-2xl font-bold outline-none lg:text-3xl">{[t.tablet, t.photoTitle, t.condition, t.steps[3]][step]}</h2>
        {step === 0 && <div className="grid gap-5">{me.tablets.length === 1 ? <p className="text-4xl font-bold text-teal">{me.tablets[0].name}</p> : <div role="radiogroup" aria-label={t.tablet} className="flex flex-wrap gap-2">{me.tablets.map(x => <button key={x.id} role="radio" aria-checked={x.id === f.device_id} className={`min-h-15 rounded-lg border-2 px-4 py-1.5 text-left leading-tight ${x.id === f.device_id ? 'border-teal bg-teal text-white' : 'border-line'}`} onClick={() => x.id !== f.device_id && (change({ f: { ...f, device_id: x.id, to: '', to_phone: '' }, photos: fresh().photos, spots: fresh().spots }), setFind(''))}><b className="block text-lg">{x.name}</b>{(x.mine || x.holder) && <span className="text-[15px]">{x.mine ? t.mine : `${t.withOther} ${x.holder}`}</span>}</button>)}</div>}
          {tablet && !tablet.mine && tablet.holder && <p className="flex gap-2 rounded-lg bg-[#f8efd9] p-3 text-[#7a5108]"><TriangleAlert size={22} className="shrink-0" />{t.elsewhere(tablet.holder)}</p>}
          <section className="rounded-xl border-l-8 border-amber bg-[#f4f7f5] p-4"><h3 className="text-[15px] text-mute">{t.from}</h3><p className="text-xl font-bold">{me.name}</p><p className="text-mute">ID {me.code}{me.phone && `, ${me.phone}`}</p>{!me.phone && phone('from_phone')}</section>
          <section className="rounded-xl border-l-8 border-[#3cab96] bg-[#f4f7f5] p-4"><h3 className={taker ? 'text-[15px] text-mute' : 'mb-2 text-xl font-bold'}>{t.to}</h3>
            {taker ? <><div className="flex items-start justify-between gap-3"><div><p className="text-xl font-bold">{taker.name}</p><p className="text-mute">ID {taker.code}</p></div><button className="min-h-10 px-2 text-teal underline" onClick={() => { change({ f: { ...f, to: '', to_phone: '' }, photos: photos.map((p, n) => n === 2 ? null : p), spots: spots.map((p, n) => n === 2 ? null : p) }); setFind('') }}>{t.another_person}</button></div>{!taker.phone && phone('to_phone')}</>
              : !tablet ? <p className="text-mute">{t.needTablet}</p> : !people.length ? <p className="text-mute">{t.alone}</p> : <>{people.length > 6 && <input className="in mb-2" aria-label={t.find} placeholder={t.find} autoComplete="off" value={find} onChange={e => setFind(e.target.value)} />}<ul className="grid max-h-64 gap-1 overflow-y-auto">{hits.map(p => <li key={p.id}><button className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg bg-white px-3 text-left hover:bg-[#e3efec]" onClick={() => change({ f: { ...f, to: p.id, to_phone: '' }, photos: photos.map((p, n) => n === 2 ? null : p), spots: spots.map((p, n) => n === 2 ? null : p) })}><span className="font-medium">{p.name}</span><span className="text-mute">{p.code}</span></button></li>)}{!hits.length && <li className="py-2 text-mute">{t.noPerson}</li>}</ul></>}</section>
          <p className="text-[15px] text-mute">{t.all} {t.privacy}</p></div>}
        {step === 1 && <><p className="mb-4 text-mute">{t.photoHelp}</p><div className="grid grid-cols-2 gap-x-4 gap-y-2">{slot(0, t.front)}{slot(1, t.back)}{slot(2, taker ? `${taker.name}` : t.person, t.personHelp)}{Array.from({ length: Math.min(3, extras + 1) }, (_, n) => slot(n + 3, t.extra, t.extraHelp))}</div></>}
        {step === 2 && <div className="grid gap-6"><div role="radiogroup" aria-label={t.condition} className="mt-2 grid grid-cols-3 gap-2.5">{conditions.map(c => <button key={c} role="radio" aria-checked={f.condition === c} {...lean} className={`lean flex min-h-32 flex-col justify-between rounded-xl border-2 p-3 text-left ${f.condition === c ? (c === 'damaged' ? 'border-bad bg-[#fbeee9]' : c === 'marks' ? 'border-[#c98216] bg-[#fdf5e6]' : 'border-teal bg-[#e3efec]') : 'border-line bg-white'}`} onClick={() => set({ condition: c })}><Mini c={c} /><span><b className="block leading-tight">{t[c]}</b><span className="block text-[15px] leading-tight text-mute">{t[`${c}Help`]}</span></span></button>)}</div>
          <div><p className="mb-1 text-xl font-bold">{t.accessories}</p>{parts.map(a => <div key={a} role="radiogroup" aria-label={t[a]} className="flex min-h-15 items-center justify-between gap-3 border-b border-line"><span className="font-medium">{t[a]}</span><span className="flex gap-1.5">{([true, false] as const).map(v => { const on = f.accessories[a] === v; return <button key={String(v)} role="radio" aria-checked={on} className={`min-h-11 rounded-lg border-2 px-3.5 font-medium ${on ? (v ? 'border-teal bg-teal text-white' : 'border-ink bg-ink text-white') : 'border-line'}`} onClick={() => set({ accessories: { ...f.accessories, [a]: v } })}>{v ? t.yes : t.no}</button> })}</span></div>)}</div>
          <label><span className="flex justify-between text-xl font-bold">{t.battery}<span className="tabular-nums">{f.battery === null ? '' : `${f.battery}%`}</span></span><input type="range" min={0} max={100} className={`mt-2 h-8 w-full accent-teal ${f.battery === null ? 'opacity-50' : ''}`} value={f.battery ?? 50} onPointerUp={e => f.battery === null && set({ battery: +e.currentTarget.value })} onChange={e => set({ battery: +e.target.value })} />{f.battery === null && <span className="text-mute">{t.setBattery}</span>}</label>
          <div><label><span className="text-xl font-bold">{f.condition === 'damaged' ? t.remarksDamaged : t.remarks}</span><textarea className="in mt-1 py-2.5" rows={3} maxLength={500} placeholder={t.remarksHint} value={f.remarks} onChange={e => set({ remarks: e.target.value })} /></label>{f.condition === 'good' && !f.remarks.trim() && <button className="mt-2 min-h-11 rounded-lg border-2 border-line px-4 font-medium text-teal" onClick={() => set({ remarks: t.fine })}>{t.fine}</button>}</div></div>}
        {step === 3 && <><dl>{row(t.tablet, tablet?.name, 0)}{row(t.give, [me.name, me.code, me.phone || f.from_phone].join(', '), 0)}{row(t.take, [taker?.name, taker?.code, f.to_phone].filter(Boolean).join(', '), 0)}
            <div className="flex items-start justify-between gap-3 border-b border-line py-2.5"><div><dt className="mb-1 text-[15px] text-mute">{t.steps[1]}</dt><dd className="flex flex-wrap gap-2">{photos.map((p, i) => p && <img key={i} src={p} alt={[t.front, t.back, t.person][i] ?? t.extra} className="h-16 w-20 rounded-md object-cover" />)}</dd></div><button className="min-h-10 px-2 text-teal underline" onClick={() => go(1)}>{t.edit}</button></div>
            {row(t.steps[2], `${f.condition && t[f.condition]}, ${t.battery} ${f.battery}%`, 2)}{row(t.accessories, parts.filter(a => f.accessories[a]).map(a => t[a]).join(', ') || t.nothing, 2)}{row(t.remarks, f.remarks, 2)}</dl>
          <label className="mt-5 flex gap-3 rounded-xl bg-[#f4f7f5] p-4"><input type="checkbox" className="mt-0.5 size-6 shrink-0 accent-teal" checked={agree} onChange={e => { setAgree(e.target.checked); setError('') }} /><span className="font-medium">{t.agree}</span></label>
          {asksPin && <section className="mt-4 rounded-xl border-l-8 border-[#3cab96] bg-[#f4f7f5] p-4"><label><span className="text-xl leading-tight font-bold">{t.acceptTitle(taker?.name ?? '')}</span><input className="in pin mt-2 text-xl tracking-widest" type="text" inputMode="numeric" name="taker-pin" autoComplete="off" data-1p-ignore data-lpignore="true" maxLength={12} value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setError('') }} /></label><p className="mt-2 text-[15px] text-mute">{demo ? t.demoPin : t.acceptHelp(tablet?.name ?? '')}</p></section>}</>}
        {camera >= 0 && <CameraView title={camera === 0 ? t.front : camera === 1 ? t.back : camera === 2 ? taker?.name ?? t.person : t.extra} who={`${tablet!.name}, ${me!.name} (${me!.code})${camera === 2 ? ` to ${taker?.name ?? ''}` : ''}`} place={place} onPhoto={(p, s) => { put(camera, p, s); setCamera(-1) }} onClose={() => setCamera(-1)} />}
        {error && <p role="alert" className="mt-5 flex gap-2 rounded-lg bg-[#fbeee9] p-3 font-medium text-bad"><TriangleAlert size={22} className="shrink-0" />{error}</p>}
        <div className="mt-6 flex items-center justify-between gap-3">{step > 0 ? <button className="plain" disabled={busy} onClick={() => go(step - 1)}><ArrowLeft size={20} />{t.prev}</button> : <span />}{step < 3 ? <button className="go" onClick={next}>{t.next}<ArrowRight size={20} /></button> : <button className="go" disabled={busy} onClick={send}>{busy ? t.sending : t.send}</button>}</div></>}
    </div></main></div>
}
function Login({ note, done }: { note: string; done: (token: string) => void }) {
  const [code, setCode] = useState(demo ? 'E05' : ''), [pin, setPin] = useState(demo ? '123456' : ''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { const r = demo ? { token: 'demo' } : await rpc<{ token?: string; error?: string }>('handover_login', { p_code: code, p_pin: pin }); if (r.token) return done(r.token); setPin(''); setError('error' in r && r.error === 'locked' ? t.locked : t.wrongLogin) } catch { setError(t.offline) }
    setBusy(false)
  }
  return <form className="grid gap-5 py-2 lg:pt-[14vh]" onSubmit={go}><div><h2 className="text-3xl font-bold">{t.login}</h2><p className="text-mute">{demo ? t.demoLogin : t.loginHelp}</p></div>{note && <p role="status" className="rounded-lg bg-[#f8efd9] p-3 text-[#7a5108]">{note}</p>}
    <label><span className="font-medium">{t.code}</span><input className="in text-xl uppercase" required name="handover-id" autoComplete="off" data-1p-ignore data-lpignore="true" autoCapitalize="characters" maxLength={20} value={code} onChange={e => setCode(e.target.value)} /></label>
    <label><span className="font-medium">{t.pin}</span><input className="in pin text-xl tracking-widest" type="text" required inputMode="numeric" name="handover-pin" autoComplete="off" data-1p-ignore data-lpignore="true" maxLength={12} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} /></label>
    {error && <p role="alert" className="flex gap-2 rounded-lg bg-[#fbeee9] p-3 font-medium text-bad"><TriangleAlert size={22} className="shrink-0" />{error}</p>}<button className="go justify-self-start" disabled={busy}>{busy ? t.entering : t.enter}<ArrowRight size={20} /></button></form>
}
/** A small tablet: whole, scratched or cracked */
const Mini = ({ c }: { c: string }) => <svg viewBox="0 0 60 42" className="h-10 w-14" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="2" width="56" height="38" rx="5" stroke="#0b5d57" fill="#fff" />{c === 'good' && <path d="m21 21 6 6 12-13" stroke="#0b5d57" />}{c === 'marks' && <path d="m36 9 12 8M34 15l9 6" stroke="#c98216" />}{c === 'damaged' && <path d="m44 2-9 13 8 4-14 9 5 4-8 8M35 15l-13-2M29 28l-16 1" stroke="#a83a1c" />}</svg>
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
