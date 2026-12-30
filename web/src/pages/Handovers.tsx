import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowRight, Copy, FileDown, Link2, Trash2 } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { db, explain, isDemo, type Handover } from '../api'
import { Month, Today } from './HandoverRecord'
import { Confirm, Empty, Field, Head, Modal, Tag, excel, lean, run, time, toast, useList, useMe } from '../ui'

const conditions: Record<Handover['condition'], [string, 'good' | 'warn' | 'bad']> = { good: ['Good', 'good'], marks: ['Light marks', 'warn'], damaged: ['Damaged', 'bad'] }
const parts: Record<string, string> = { charger: 'Charger', cable: 'Cable', cover: 'Cover', pen: 'Pen' }
const day = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const photoName = (i: number) => ['Front', 'Back', 'Taken by'][i] ?? `Photo ${i + 1}`

const tabs = [['', 'Entries'], ['today', 'Today'], ['month', 'Monthly record']] as const
export default function Handovers() {
  const [params, setParams] = useSearchParams(), tab = params.get('view') ?? '', { canManage } = useMe(), [link, setLink] = useState(false)
  return <><Head title="Handovers" sub="Who gave which tablet to whom, with photos.">{canManage && <button className="btn" onClick={() => setLink(true)}><Link2 size={17} />Page for employees</button>}</Head>
    <div role="group" aria-label="View" className="mb-5 flex flex-wrap gap-2">{tabs.map(([k, l]) => <button key={k} aria-pressed={tab === k} className={`chip ${tab === k ? 'chip-on' : ''}`} onClick={() => setParams(k ? { view: k } : {})}>{l}</button>)}</div>
    {tab === 'today' ? <Today onOpen={no => setParams({ entry: String(no) })} /> : tab === 'month' ? <Month /> : <Entries />}{link && <Share onClose={() => setLink(false)} />}</>
}

function Entries() {
  const q = useList<Handover>('handovers', { eq: { status: 'done' }, order: 'created_at', desc: true }), { canManage } = useMe(), [params, setParams] = useSearchParams()
  const [find, setFind] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [state, setState] = useState(''), [busy, setBusy] = useState(''), [limit, setLimit] = useState(24)
  const rows = useMemo(() => (q.data ?? []).filter(h => (!state || h.condition === state) && (!from || day(new Date(h.created_at)) >= from) && (!to || day(new Date(h.created_at)) <= to) && `${h.no} ${h.tablet} ${h.from_name} ${h.from_code} ${h.to_name} ${h.to_code} ${h.remarks}`.toLowerCase().includes(find.trim().toLowerCase())), [q.data, find, from, to, state])
  const shown = rows.slice(0, limit), urls = usePhotos(shown.flatMap(h => h.photos)), open = q.data?.find(h => String(h.no) === params.get('entry'))
  const save = async () => {
    setBusy('Preparing...')
    await run(async () => {
      const most = Math.max(0, ...rows.map(h => h.photos.length)), images: Parameters<typeof excel>[3] = []
      for (let i = 0; i < rows.length; i++) {
        setBusy(`Photos ${i + 1} of ${rows.length}`)
        const links = await db.photos(rows[i].photos)
        await Promise.all(rows[i].photos.map(async (p, n) => { const small = links[p] && await thumbnail(links[p]); if (small) images.push({ row: i, column: 15 + n, ...small }) }))
      }
      await excel('handovers', ['No.', 'Date', 'Tablet', 'Given by', 'ID', 'Phone', 'Taken by', 'ID', 'Phone', 'Condition', 'Given with it', 'Battery %', 'Remarks', 'Location', 'Area', ...Array.from({ length: most }, (_, i) => photoName(i))],
        rows.map(h => [h.no, new Date(h.created_at).toLocaleString('en-IN'), h.tablet, h.from_name, h.from_code, h.from_phone, h.to_name, h.to_code, h.to_phone, conditions[h.condition][0], h.accessories.map(a => parts[a]).join(', '), h.battery, h.remarks, h.spots?.[0] ? `${h.spots[0].lat}, ${h.spots[0].lng}` : '', h.place === '' ? 'Outside' : h.place ?? '', ...Array(most).fill('')]), images, 100)
    }, 'Excel file saved')
    setBusy('')
  }
  return <><div className="card mb-5 flex flex-wrap items-end gap-3 p-4"><div className="min-w-56 flex-1"><Field label="Find"><input className="field" placeholder="Tablet, name or ID" value={find} onChange={e => setFind(e.target.value)} /></Field></div><Field label="From"><input type="date" className="field" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></Field><Field label="To"><input type="date" className="field" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></Field>
      <div role="group" aria-label="Condition" className="flex flex-wrap gap-1.5">{[['', 'All'], ...Object.entries(conditions).map(([k, [l]]) => [k, l])].map(([k, l]) => <button key={k} aria-pressed={state === k} className={`chip ${state === k ? 'chip-on' : ''}`} onClick={() => setState(k)}>{l}<span className="tabular-nums opacity-70">{(q.data ?? []).filter(h => !k || h.condition === k).length}</span></button>)}</div><button className="btn btn-main ml-auto" disabled={!rows.length || !!busy} onClick={save}><FileDown size={17} />{busy || `Excel (${rows.length})`}</button></div>
    {q.error && <p role="alert" className="mb-4 text-bad">{q.error}</p>}
    {!q.data ? <div className="card"><Empty>Loading...</Empty></div> : !rows.length ? <div className="card"><Empty>{q.data.length ? 'No handover matches this search.' : 'No handovers yet. Every entry that employees make appears here.'}</Empty></div> : <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" {...lean}>{shown.map(h => <li key={h.id}><button data-lean className="card tilt block w-full overflow-hidden text-left" onClick={() => setParams({ entry: String(h.no) })}>
        <span className="grid h-36 grid-cols-2 gap-0.5 bg-side">{[0, 1].map(i => <span key={i} className="overflow-hidden bg-[#143f3a]">{urls[h.photos[i]] && <img src={urls[h.photos[i]]} alt={`${h.tablet}, ${photoName(i).toLowerCase()}`} loading="lazy" className="size-full object-cover" />}</span>)}</span>
        <span className="block p-4"><span className="flex items-center justify-between gap-2"><b className="text-lg font-bold">{h.tablet}</b><span className="flex gap-1.5">{h.place === '' && <Tag tone="bad">Outside area</Tag>}<Tag tone={conditions[h.condition][1]}>{conditions[h.condition][0]}</Tag></span></span><span className="mt-1 flex items-center gap-2"><span className="truncate">{h.from_name}</span><ArrowRight size={16} className="shrink-0 text-amber" aria-label="to" /><span className="truncate font-medium">{h.to_name}</span></span><span className="mt-1 flex justify-between text-sm text-mute"><span>{time(h.created_at)}</span><span>No. {h.no}, {h.photos.length} photos</span></span></span></button></li>)}</ul>
      {rows.length > limit && <button className="btn mx-auto mt-5 flex" onClick={() => setLimit(limit + 24)}>Show more ({rows.length - limit})</button>}</>}
    {open && <Entry key={open.id} h={open} canManage={canManage} onClose={() => setParams({})} onDeleted={() => { setParams({}); q.reload() }} />}</>
}

/** Private photos open through links that expire. Links are kept until then, so the pictures do not reload. */
function usePhotos(paths: string[]) {
  const [urls, setUrls] = useState<Record<string, string>>({}), asked = useRef(new Set<string>()), key = paths.join()
  useEffect(() => { const want = paths.filter(p => !asked.current.has(p)); if (!want.length) return; want.forEach(p => asked.current.add(p)); db.photos(want).then(u => setUrls(x => ({ ...x, ...u })), e => { want.forEach(p => asked.current.delete(p)); toast(explain(e), true) }) }, [key])
  return urls
}
async function thumbnail(src: string) {
  try {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src; await img.decode()
    const k = Math.min(320 / img.naturalWidth, 256 / img.naturalHeight), c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const content = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.8)); return content && { content, width: c.width / 2, height: c.height / 2 }
  } catch { return null }
}

function Entry({ h, canManage, onClose, onDeleted }: { h: Handover; canManage: boolean; onClose: () => void; onDeleted: () => void }) {
  const urls = usePhotos(h.photos), [at, setAt] = useState(0), [ask, setAsk] = useState(false)
  if (ask) return <Confirm bad title={`Delete entry ${h.no}?`} text="The entry and its photos are removed for good. This cannot be undone." action="Delete" onYes={async () => { if (await run(async () => { await db.removePhotos(h.photos); await db.remove('handovers', h.id) }, 'Entry deleted')) onDeleted() }} onClose={() => setAsk(false)} />
  return <Modal wide title={`Entry ${h.no}, ${h.tablet}`} onClose={onClose}>
    <a href={urls[h.photos[at]]} target="_blank" rel="noopener" className="block h-72 overflow-hidden rounded-[6px] bg-side sm:h-96" aria-label={`Open ${photoName(at).toLowerCase()} photo in full size`}>{urls[h.photos[at]] && <img src={urls[h.photos[at]]} alt={`${h.tablet}, ${photoName(at).toLowerCase()}`} className="size-full object-contain" />}</a>
    <div className="mt-2 flex flex-wrap gap-2">{h.photos.map((p, i) => <button key={p} aria-pressed={i === at} className={`w-20 overflow-hidden rounded-[5px] border-2 text-sm ${i === at ? 'border-brand' : 'border-line'}`} onClick={() => setAt(i)}><span className="block h-14 bg-paper">{urls[p] && <img src={urls[p]} alt="" className="size-full object-cover" />}</span>{photoName(i)}</button>)}</div>
    {h.spots?.[at] ? <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">{h.place != null && <Tag tone={h.place ? 'good' : 'bad'}>{h.place ? `In ${h.place}` : 'Outside every area'}</Tag>}<span className="tabular-nums">{h.spots[at].lat}, {h.spots[at].lng}</span><span className="text-mute">within {h.spots[at].acc} m</span><a className="text-brand underline" target="_blank" rel="noopener" href={`https://www.google.com/maps/search/?api=1&query=${h.spots[at].lat},${h.spots[at].lng}`}>Open map</a></p> : <p className="mt-3 text-mute">No location was saved with this photo.</p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2">{([['Given by', h.from_name, h.from_code, h.from_phone, 'border-l-amber'], ['Taken by', h.to_name, h.to_code, h.to_phone, 'border-l-brand']] as const).map(([l, n, c, p, edge]) => <div key={l} className={`rounded-[5px] border border-l-4 border-line p-3 ${edge}`}><p className="text-sm text-mute">{l}</p><p className="text-lg font-bold">{n}</p><p className="text-mute">{c && `ID ${c}`}{c && p && ', '}{p && <a className="text-brand underline" href={`tel:${p.replace(/[^+0-9]/g, '')}`}>{p}</a>}</p>{l === 'Taken by' && h.accepted_at && <p className="mt-1 text-sm font-medium text-brand">Confirmed with their own PIN</p>}</div>)}</div>
    {h.holder_name && h.holder_id !== h.from_employee && <p className="mt-3 rounded-[5px] bg-warn-soft p-3 text-warn">Before this entry, the records had the tablet with {h.holder_name}. A handover in between was probably not recorded.</p>}
    <dl className="mt-4 grid grid-cols-2 gap-4">{([['Date', time(h.created_at)], ['Condition', <Tag key="c" tone={conditions[h.condition][1]}>{conditions[h.condition][0]}</Tag>], ['Given with it', h.accessories.map(a => parts[a]).join(', ') || 'Nothing'], ['Battery', h.battery == null ? '-' : `${h.battery}%`]] as const).map(([k, v]) => <div key={k}><dt className="text-sm text-mute">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>{h.remarks && <p className="mt-4 rounded-[5px] bg-paper p-3 break-words whitespace-pre-line">{h.remarks}</p>}
    {canManage && <button className="btn btn-bad mt-5" onClick={() => setAsk(true)}><Trash2 size={16} />Delete entry</button>}</Modal>
}

function Share({ onClose }: { onClose: () => void }) {
  const url = `https://device-guard-mdm.vercel.app/handover${isDemo ? '?demo' : ''}`
  const code = useMemo(() => { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 6, margin: 12, scalable: true }) }, [url])
  return <Modal title="Page for employees" onClose={onClose}><p className="mb-3">Employees sign in with their ID and PIN and see only their own tablet. Without an ID and PIN the page shows nothing.</p>
    <div role="img" aria-label="QR code of the page" className="mx-auto mb-3 size-56 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: code }} /><p className="mb-4 rounded-[5px] bg-paper p-3 text-sm break-all select-all">{url}</p>
    <div className="flex flex-wrap gap-2"><button className="btn btn-main" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast('Select the link and copy it.', true))}><Copy size={16} />Copy link</button><a className="btn" href={url} target="_blank" rel="noopener">Open page</a></div></Modal>
}
