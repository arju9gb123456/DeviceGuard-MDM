import { useEffect, useState } from 'react'

export type Spot = { lat: number; lng: number; acc: number; at: string }
const good = 100, settle = 10e3, stale = 120e3
let last: Spot | null = null

/** Where the phone is, while `on`. A photo can be taken once it is known within 100 m, or after ten seconds with the best the phone has. */
export function useSpot(on: boolean, sample: boolean) {
  const [spot, setSpot] = useState(last), [problem, setProblem] = useState<'' | 'denied' | 'off'>(''), [settled, setSettled] = useState(false), [, tick] = useState(0), [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!on) return
    setProblem(''); setSettled(false)
    const got = (s: Spot) => { last = s; setSpot(s); setProblem('') }
    if (sample) return got({ lat: 23.268512, lng: 77.307201, acc: 12, at: new Date().toISOString() })
    if (!navigator.geolocation) return setProblem('off')
    const ok = (p: GeolocationPosition) => got({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy), at: new Date().toISOString() })
    const bad = (e: GeolocationPositionError) => { if (e.code === 1) { last = null; setSpot(null); setProblem('denied') } else if (!last || Date.now() - +new Date(last.at) > stale) setProblem('off') }
    const o = { enableHighAccuracy: true, timeout: 20e3, maximumAge: 0 }, id = navigator.geolocation.watchPosition(ok, bad, o)
    // A phone that lies still may send nothing new, so ask again
    const ask = setInterval(() => { navigator.geolocation.getCurrentPosition(ok, bad, o); tick(n => n + 1) }, 20e3), late = setTimeout(() => setSettled(true), settle)
    return () => { navigator.geolocation.clearWatch(id); clearInterval(ask); clearTimeout(late) }
  }, [on, turn])
  const fresh = spot && (sample || Date.now() - +new Date(spot.at) < stale) ? spot : null
  return { spot: fresh, ready: !problem && !!fresh && (sample || fresh.acc <= good || settled), problem, retry: () => setTurn(n => n + 1) }
}
