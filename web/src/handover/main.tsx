import { StrictMode, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createClient } from '@supabase/supabase-js'
import { ArrowLeft, ArrowRight, Camera, Check, CircleCheck, Plus, RefreshCw, ShieldAlert, Trash2, TriangleAlert } from 'lucide-react'
import '@fontsource/mukta/400.css'
import '@fontsource/mukta/500.css'
import '@fontsource/mukta/700.css'
import './handover.css'
import Stage from './Stage'
import { words } from './words'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined, pub = import.meta.env.VITE_SUPABASE_KEY as string | undefined
const demo = new URLSearchParams(location.search).has('demo') || !url || !pub, key = location.hash.slice(1)
const sb = demo ? null : createClient(url!, pub!, { auth: { persistSession: false, autoRefreshToken: false } })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function rpc<T>(name: string, args: object): Promise<T> { const { data, error } = await sb!.rpc(name, args); if (error) throw new Error(error.message); return data as T }

type Tablet = { id: string; name: string }
const parts = ['charger', 'cable', 'cover', 'pen'] as const, conditions = ['good', 'marks', 'damaged'] as const
const blank = { device_id: '', from_name: '', from_code: '', from_phone: '', to_name: '', to_code: '', to_phone: '', condition: '' as '' | typeof conditions[number], accessories: [] as string[], battery: 80, remarks: '' }
type Form = typeof blank
/** Photo 0 is the front, 1 the back, 2 to 5 are extra. Kept with the form, because some phones restart the page after using the camera. */
type Draft = { f: Form; photos: (string | null)[]; step: number }
const fresh = (): Draft => ({ f: blank, photos: [null, null], step: 0 })
const load = (): Draft => { try { return JSON.parse(sessionStorage.getItem('handover')!) ?? fresh() } catch { return fresh() } }
const store = (d: Draft | null) => { try { d ? sessionStorage.setItem('handover', JSON.stringify(d)) : sessionStorage.removeItem('handover') } catch { /* full or blocked: the page still works */ } }

/** Smaller file, upright, and without the place and phone details a camera adds. */
async function shrink(file: File) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.78)
}
const lean = { onPointerMove: (e: PointerEvent<HTMLElement>) => { if (e.pointerType !== 'mouse') return; const r = e.currentTarget.getBoundingClientRect(), s = e.currentTarget.style; s.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 16 + 'deg'); s.setProperty('--rx', -((e.clientY - r.top) / r.height - .5) * 16 + 'deg') }, onPointerLeave: (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.removeProperty('--ry'); e.currentTarget.style.removeProperty('--rx') } }

function App() {
  const [lang, setLang] = useState<'hi' | 'en'>(() => { try { return localStorage.getItem('handover_lang') === 'en' ? 'en' : 'hi' } catch { return 'hi' } }), t = words[lang]
  const [tablets, setTablets] = useState<Tablet[] | null>(null), [fatal, setFatal] = useState<'' | 'badLink' | 'offline'>(''), [draft, setDraft] = useState(load), { f, photos, step } = draft
  const [error, setError] = useState(''), [side, setSide] = useState<'front' | 'back'>('front'), [agree, setAgree] = useState(false), [busy, setBusy] = useState(false), [taking, setTaking] = useState(-1), [number, setNumber] = useState<number | null>(null)
  const ticket = useRef<{ id: string; ticket: string; sent: number[] } | null>(null), top = useRef<HTMLHeadingElement>(null)
  const open = async () => { setFatal(''); try { setTablets(demo ? Array.from({ length: 10 }, (_, i) => ({ id: 'd' + i, name: 'Tab ' + String(i + 1).padStart(2, '0') })) : await rpc<Tablet[]>('handover_tablets', { p_key: key })) } catch (e) { setFatal(String(e).includes('bad_link') ? 'badLink' : 'offline') } }
  useEffect(() => { open() }, [])
  useEffect(() => { document.documentElement.lang = lang; document.title = t.title; try { localStorage.setItem('handover_lang', lang) } catch { /* not kept */ } }, [lang])
  useEffect(() => { if (number === null) store(draft) }, [draft, number])
  // Any change after a failed send starts a new entry, so the record always matches what is on the screen
  const change = (d: Partial<Draft>) => { setDraft(x => ({ ...x, ...d })); setError(''); if (d.f || d.photos) ticket.current = null }
  const set = (p: Partial<Form>) => change({ f: { ...f, ...p } }), tablet = tablets?.find(x => x.id === f.device_id)
  const check = (s: number): string => {
    if (s === 0) return !tablet ? t.needTablet : f.from_name.trim().length < 2 ? t.needFrom : f.to_name.trim().length < 2 ? t.needTo : f.from_name.trim().toLowerCase() === f.to_name.trim().toLowerCase() && (!f.from_code || f.from_code === f.to_code) ? t.same : [f.from_phone, f.to_phone].some(p => !/^[+0-9 -]{0,20}$/.test(p.trim())) ? t.badPhone : ''
    if (s === 1) return photos[0] && photos[1] ? '' : t.needPhotos
    if (s === 2) return !f.condition ? t.needCondition : f.condition === 'damaged' && !f.remarks.trim() ? t.needRemarks : ''
    return agree ? '' : t.needAgree
  }
  const go = (s: number) => { setDraft(x => ({ ...x, step: s })); setError(''); setSide('front'); requestAnimationFrame(() => { top.current?.focus({ preventScroll: true }); top.current?.closest('main')?.scrollTo(0, 0); scrollTo(0, 0) }) }
  const next = () => { const e = check(step); if (e) return setError(e); go(step + 1) }
  const photo = async (i: number, file?: File) => {
    if (!file) return
    setTaking(i); setError('')
    try { const p = await shrink(file), n = [...photos]; n[i] = p; change({ photos: n }); setSide(i === 0 && !n[1] ? 'back' : i === 1 ? 'back' : 'front') } catch { setError(t.badPhoto) }
    setTaking(-1)
  }
  const send = async () => {
    for (const s of [0, 1, 2, 3]) { const e = check(s); if (e) { if (s < 3) go(s); return setError(e) } }
    setBusy(true); setError('')
    try {
      if (demo) { await wait(1200); setNumber(42) } else {
        const tk = ticket.current ??= { ...(await rpc<{ id: string; ticket: string }>('start_handover', { p_key: key, p: f })), sent: [] }
        const list = photos.filter(Boolean) as string[]
        await Promise.all(list.map(async (p, i) => {
          if (tk.sent.includes(i)) return
          const { error } = await sb!.storage.from('handovers').upload(`${tk.id}/${tk.ticket}/${i + 1}.jpg`, await (await fetch(p)).blob(), { contentType: 'image/jpeg' })
          if (error && !/exists/i.test(error.message)) throw error
          tk.sent.push(i)
        }))
        setNumber(await rpc<number>('finish_handover', { p_id: tk.id, p_ticket: tk.ticket }))
      }
      store(null); setSide('front'); scrollTo(0, 0)
    } catch (e) {
      const m = String((e as Error).message ?? e)
      if (m.includes('bad_link')) { ticket.current = null; setError(t.badLink) } else setError(!navigator.onLine || /fetch|network/i.test(m) ? t.offline : m.includes('too_many') ? t.busy : m.includes('device_not_found') ? t.gone : t.failed)
    }
    setBusy(false)
  }
  const again = () => { ticket.current = null; setNumber(null); setAgree(false); setDraft(fresh()); setSide('front') }

  const at = number !== null ? 1 : [-1, -.45, .1, .55][step] ?? -1
  const person = (who: 'from' | 'to') => <fieldset className={`rounded-xl border-l-8 bg-[#f4f7f5] p-4 ${who === 'from' ? 'border-amber' : 'border-[#3cab96]'}`}><legend className="float-left mb-3 w-full text-xl font-bold">{t[who]}</legend><div className="clear-both grid gap-3 sm:grid-cols-2">
    <label className="sm:col-span-2"><span className="font-medium">{t.name}</span><input className="in" autoComplete="off" maxLength={80} value={f[`${who}_name`]} onChange={e => set({ [`${who}_name`]: e.target.value })} /></label>
    <label><span className="font-medium">{t.code}</span> <span className="text-mute">({t.optional})</span><input className="in" autoComplete="off" maxLength={40} value={f[`${who}_code`]} onChange={e => set({ [`${who}_code`]: e.target.value })} /></label>
    <label><span className="font-medium">{t.phone}</span> <span className="text-mute">({t.optional})</span><input className="in" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={f[`${who}_phone`]} onChange={e => set({ [`${who}_phone`]: e.target.value })} /></label></div></fieldset>
  const slot = (i: number, label: string, help?: string) => <div key={i} className="min-w-0"><label {...lean} className={`lean relative block aspect-[3/2] overflow-hidden rounded-xl border-2 focus-within:outline-3 focus-within:outline-amber ${photos[i] ? 'border-teal' : 'border-dashed border-[#8fa39d] bg-[#f4f7f5]'}`} onPointerEnter={() => i < 2 && setSide(i ? 'back' : 'front')}>
      <input type="file" accept="image/*" capture="environment" className="absolute inset-0 z-10 size-full cursor-pointer opacity-0" aria-label={`${label}: ${photos[i] ? t.again : t.tap}`} onChange={e => { photo(i, e.target.files?.[0]); e.target.value = '' }} />
      {photos[i] ? <img src={photos[i]!} alt={label} className="size-full object-cover" /> : <span className="grid size-full place-content-center justify-items-center gap-1 p-2 text-center text-teal">{taking === i ? <span className="font-medium">{t.working}</span> : <>{i < 2 ? <Camera size={34} strokeWidth={1.6} /> : <Plus size={30} />}<b className="font-bold">{i < 2 ? t.tap : label}</b>{help && <span className="text-[15px] leading-tight text-mute">{help}</span>}</>}</span>}</label>
    <div className="mt-1 flex min-h-10 items-center justify-between gap-2"><span className="font-medium">{i < 2 || photos[i] ? label : ''}</span>{photos[i] && (i < 2 ? <span className="flex items-center gap-1 text-teal"><Check size={18} />{t.again}</span> : <button className="flex min-h-10 items-center gap-1 text-bad" onClick={() => change({ photos: photos.filter((_, n) => n !== i) })}><Trash2 size={16} />{t.remove}</button>)}</div></div>
  const row = (k: string, v: ReactNode, s: number) => <div className="flex items-start justify-between gap-3 border-b border-line py-2.5"><div className="min-w-0"><dt className="text-[15px] text-mute">{k}</dt><dd className="font-medium break-words">{v}</dd></div><button className="min-h-10 shrink-0 px-2 text-teal underline" onClick={() => go(s)}>{t.edit}<span className="sr-only"> {k}</span></button></div>
  const extras = photos.length - 2, language = <button className="min-h-11 rounded-lg px-3 font-medium text-white hover:bg-white/10" lang={lang === 'hi' ? 'en' : 'hi'} onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}>{t.other}</button>

  if (fatal || !tablets) return <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-8 text-center text-xl text-white">{fatal ? <><ShieldAlert size={44} className="text-amber" /><p className="max-w-sm">{t[fatal]}</p>{fatal === 'offline' && <button className="go" onClick={open}><RefreshCw size={20} />{t.retry}</button>}{language}</> : <p>{t.loading}</p>}</main>
  return <div className="lg:grid lg:h-dvh lg:grid-cols-[1.05fr_1fr]">
    <header className="relative h-[250px] sm:h-[300px] lg:h-dvh"><div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between py-2 pr-2 pl-4 lg:px-6 lg:pt-4"><h1 className="text-xl font-bold text-white lg:text-2xl">{t.title}</h1>{language}</div>
      <Stage t={t} at={at} side={side} tablet={tablet?.name ?? ''} battery={f.battery} front={photos[0] ?? undefined} back={photos[1] ?? undefined} from={f.from_name.trim()} to={f.to_name.trim()} done={number !== null} /></header>
    <main className="relative z-10 min-h-[calc(100dvh-250px)] bg-white px-4 pt-5 pb-10 sm:px-8 lg:h-dvh lg:overflow-y-auto lg:pt-8"><div className="mx-auto max-w-xl">
      {demo && <p className="mb-4 rounded-lg bg-[#f8efd9] px-3 py-2 text-[#7a5108]">{t.demo}</p>}
      {number !== null ? <section className="py-6" aria-live="polite"><CircleCheck size={56} className="text-teal" /><h2 className="mt-3 text-3xl font-bold">{t.done}</h2><p className="mt-2 text-xl">{tablet?.name}. {t.now} <b>{f.to_name}</b></p><p className="mt-6 text-mute">{t.number}</p><p className="text-6xl font-bold text-teal tabular-nums">{number}</p><p className="mt-2">{new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p><p className="mt-4 text-mute">{t.keep}</p><button className="go mt-6" onClick={again}>{t.another}</button></section> : <>
        <ol className="mb-5 grid grid-cols-4 gap-1.5" aria-label={t.title}>{t.steps.map((s, i) => <li key={s}><button className={`w-full rounded text-left text-[15px] leading-tight ${i === step ? 'font-bold text-teal' : 'text-mute'}`} aria-current={i === step ? 'step' : undefined} disabled={i > step} style={{ cursor: i > step ? 'default' : 'pointer' }} onClick={() => go(i)}><span className={`mb-1.5 block h-1.5 rounded-full ${i <= step ? 'bg-teal' : 'bg-line'}`} />{s}</button></li>)}</ol>
        <h2 ref={top} tabIndex={-1} className="mb-1 text-2xl font-bold outline-none lg:text-3xl">{[t.tablet, t.photoTitle, t.condition, t.steps[3]][step]}</h2>
        {step === 0 && <div className="grid gap-5"><select className="in font-medium" aria-label={t.tablet} value={f.device_id} onChange={e => set({ device_id: e.target.value })}><option value="">{t.choose}</option>{tablets.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{person('from')}{person('to')}<p className="text-[15px] text-mute">{t.privacy}</p></div>}
        {step === 1 && <><p className="mb-4 text-mute">{t.photoHelp}</p><div className="grid grid-cols-2 gap-x-4 gap-y-2">{slot(0, t.front)}{slot(1, t.back)}{Array.from({ length: Math.min(4, extras + 1) }, (_, n) => slot(n + 2, t.extra, t.extraHelp))}</div></>}
        {step === 2 && <div className="grid gap-6"><div role="radiogroup" aria-label={t.condition} className="mt-2 grid grid-cols-3 gap-2.5">{conditions.map(c => <button key={c} role="radio" aria-checked={f.condition === c} {...lean} className={`lean flex min-h-32 flex-col justify-between rounded-xl border-2 p-3 text-left ${f.condition === c ? (c === 'damaged' ? 'border-bad bg-[#fbeee9]' : c === 'marks' ? 'border-[#c98216] bg-[#fdf5e6]' : 'border-teal bg-[#e3efec]') : 'border-line bg-white'}`} onClick={() => set({ condition: c })}><Mini c={c} /><span><b className="block leading-tight">{t[c]}</b><span className="block text-[15px] leading-tight text-mute">{t[`${c}Help`]}</span></span></button>)}</div>
          <div><p className="mb-2 text-xl font-bold">{t.accessories}</p><div className="flex flex-wrap gap-2">{parts.map(a => { const on = f.accessories.includes(a); return <button key={a} aria-pressed={on} className={`flex min-h-12 items-center gap-2 rounded-lg border-2 px-4 font-medium ${on ? 'border-teal bg-teal text-white' : 'border-line'}`} onClick={() => set({ accessories: on ? f.accessories.filter(x => x !== a) : [...f.accessories, a] })}>{on ? <Check size={18} /> : <Plus size={18} />}{t[a]}</button> })}</div></div>
          <label><span className="flex justify-between text-xl font-bold">{t.battery}<span className="tabular-nums">{f.battery}%</span></span><input type="range" min={0} max={100} className="mt-2 h-8 w-full accent-teal" value={f.battery} onChange={e => set({ battery: +e.target.value })} /></label>
          <label><span className="text-xl font-bold">{f.condition === 'damaged' ? t.remarksDamaged : t.remarks}</span>{f.condition !== 'damaged' && <span className="text-mute"> ({t.optional})</span>}<textarea className="in mt-1 py-2.5" rows={3} maxLength={500} placeholder={t.remarksHint} value={f.remarks} onChange={e => set({ remarks: e.target.value })} /></label></div>}
        {step === 3 && <><dl>{row(t.tablet, tablet?.name, 0)}{row(t.give, [f.from_name, f.from_code, f.from_phone].filter(x => x.trim()).join(', '), 0)}{row(t.take, [f.to_name, f.to_code, f.to_phone].filter(x => x.trim()).join(', '), 0)}
            <div className="flex items-start justify-between gap-3 border-b border-line py-2.5"><div><dt className="mb-1 text-[15px] text-mute">{t.steps[1]}</dt><dd className="flex flex-wrap gap-2">{photos.map((p, i) => p && <img key={i} src={p} alt={[t.front, t.back][i] ?? t.extra} className="h-16 w-20 rounded-md object-cover" />)}</dd></div><button className="min-h-10 px-2 text-teal underline" onClick={() => go(1)}>{t.edit}</button></div>
            {row(t.steps[2], `${f.condition && t[f.condition]}, ${t.battery} ${f.battery}%`, 2)}{row(t.accessories, f.accessories.map(a => t[a as typeof parts[number]]).join(', ') || t.nothing, 2)}{f.remarks.trim() && row(t.remarks, f.remarks, 2)}</dl>
          <label className="mt-5 flex gap-3 rounded-xl bg-[#f4f7f5] p-4"><input type="checkbox" className="mt-0.5 size-6 shrink-0 accent-teal" checked={agree} onChange={e => { setAgree(e.target.checked); setError('') }} /><span className="font-medium">{t.agree}</span></label></>}
        {error && <p role="alert" className="mt-5 flex gap-2 rounded-lg bg-[#fbeee9] p-3 font-medium text-bad"><TriangleAlert size={22} className="shrink-0" />{error}</p>}
        <div className="mt-6 flex items-center justify-between gap-3">{step > 0 ? <button className="plain" disabled={busy} onClick={() => go(step - 1)}><ArrowLeft size={20} />{t.prev}</button> : <span />}{step < 3 ? <button className="go" disabled={taking >= 0} onClick={next}>{t.next}<ArrowRight size={20} /></button> : <button className="go" disabled={busy} onClick={send}>{busy ? t.sending : t.send}</button>}</div></>}
    </div></main></div>
}
/** A small tablet: whole, scratched or cracked */
const Mini = ({ c }: { c: string }) => <svg viewBox="0 0 60 42" className="h-10 w-14" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="2" width="56" height="38" rx="5" stroke="#0b5d57" fill="#fff" />{c === 'good' && <path d="m21 21 6 6 12-13" stroke="#0b5d57" />}{c === 'marks' && <path d="m36 9 12 8M34 15l9 6" stroke="#c98216" />}{c === 'damaged' && <path d="m44 2-9 13 8 4-14 9 5 4-8 8M35 15l-13-2M29 28l-16 1" stroke="#a83a1c" />}</svg>
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
