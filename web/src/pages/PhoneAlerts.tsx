import { useEffect, useState } from 'react'
import { db, explain } from '../api'
import { Check, alertNames, run } from '../ui'

type Push = { topic: string; types: string[] } | null
export default function PhoneAlerts() {
  const [p, setP] = useState<Push>(null), [error, setError] = useState(''), [ready, setReady] = useState(false)
  const load = (fresh = false) => db.rpc<Push>('get_push', { p_new_topic: fresh }).then(x => { setP(x); setError(''); setReady(true) }, e => setError(explain(e)))
  useEffect(() => { load() }, [])
  const flip = async (t: string, on: boolean) => { const types = on ? [...p!.types, t] : p!.types.filter(x => x !== t); if (await run(() => db.rpc('set_push_types', { p_types: types }), 'Saved')) setP({ ...p!, types }) }
  return <section className="card p-5"><h2 className="text-lg font-semibold">Phone alerts</h2><p className="mt-1 mb-4 text-mute">Rings your phone through the free ntfy app. It sends the tablet's name and the problem, never its coordinates.</p>{error && <p role="alert" className="text-bad">{error}</p>}
    {ready && !p && <button className="btn btn-main" onClick={() => load(true)}>Set up phone alerts</button>}
    {p && <><ol className="mb-4 list-decimal space-y-1.5 pl-5"><li>Install <b className="font-medium">ntfy</b> from the Play Store or App Store.</li><li>Tap +, and enter this topic:<code className="mt-1 block rounded-md bg-brand-soft px-3 py-2 font-semibold break-all text-brand select-all">{p.topic}</code></li><li>To keep it ringing until you look: ntfy settings, "Keep alerting for highest priority".</li></ol>
      <p className="mb-4 text-mute">Anyone who knows the topic can read the alerts, so share it only with people who should get them.</p><p className="font-medium">Ring for</p>{Object.entries(alertNames).map(([t, l]) => <Check key={t} label={l} value={p.types.includes(t)} onChange={v => flip(t, v)} />)}
      <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-main" onClick={() => run(() => db.rpc('test_push'), 'Test sent. Your phone should ring.')}>Send test</button><button className="btn" onClick={() => load(true)}>Replace topic</button></div></>}</section>
}
