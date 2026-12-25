import { useEffect, useRef, type PointerEvent } from 'react'
import type { Words } from './words'

/** The tablet travels from the giver to the taker as the form fills up. Its two faces show the photos that were taken. */
export default function Stage({ t, at, side, tablet, battery, front, back, from, to, face, done }: { t: Words; at: number; side: 'front' | 'back'; tablet: string; battery: number | null; front?: string; back?: string; from: string; to: string; face?: string; done: boolean }) {
  const el = useRef<HTMLDivElement>(null), turn = useRef({ yaw: 0, x: 0, held: false })
  const set = (k: string, v: string) => el.current?.style.setProperty(k, v)
  useEffect(() => { turn.current.yaw = 0; set('--drag', '0deg') }, [side, done])
  const move = (e: PointerEvent) => {
    const r = el.current!.getBoundingClientRect()
    if (turn.current.held) { turn.current.yaw += (e.clientX - turn.current.x) * 0.7; turn.current.x = e.clientX; set('--drag', turn.current.yaw + 'deg') }
    else if (e.pointerType === 'mouse') { set('--tx', ((e.clientX - r.left) / r.width - .5) * 26 + 'deg'); set('--ty', -((e.clientY - r.top) / r.height - .5) * 16 + 'deg') }
  }
  const drop = () => { turn.current.held = false; el.current?.classList.remove('held') }
  return <div ref={el} className={`stage ${done ? 'stage-done' : ''}`} style={{ '--at': at, '--face': side === 'front' ? '-22deg' : '158deg' } as React.CSSProperties} onPointerMove={move} onPointerLeave={() => { drop(); set('--tx', '0deg'); set('--ty', '0deg') }}
    onPointerDown={e => { if (e.pointerType === 'mouse') e.preventDefault(); turn.current.held = true; turn.current.x = e.clientX; el.current?.classList.add('held') }} onPointerUp={drop} onPointerCancel={drop}>
    <div className="floor" aria-hidden="true"><i className="pad pad-from" /><i className="lane" /><i className="pad pad-to" /></div>
    <div className="mover" aria-hidden="true"><i className="shade" /><div className="slate">
      <div className="slate-back">{back ? <img src={back} alt="" draggable={false} /> : <><i className="lens" /><span>{tablet || t.title}</span></>}</div><i className="edge e-r" /><i className="edge e-l" /><i className="edge e-t" /><i className="edge e-b" />
      <div className="slate-front">{front ? <img src={front} alt="" draggable={false} /> : <div className="glass"><b>{tablet || t.choose}</b><i className="charge"><i style={{ width: `${battery ?? 60}%` }} /></i></div>}<i className="shine" /></div></div></div>
    <div className="who who-from"><span>{t.give}</span><b>{from || '...'}</b></div><div className="who who-to">{face && <img src={face} alt="" />}<span>{t.take}</span><b>{to || '...'}</b></div>
    <p className="hint" aria-hidden="true">{t.turn}</p>
  </div>
}
