import { useEffect, useRef, useState } from 'react'
import { MapPin, RefreshCw, X } from 'lucide-react'
import type { Spot, useSpot } from './place'

const stamp = (s: Spot, at: Date, who: string) => [`Lat ${s.lat.toFixed(6)}, Long ${s.lng.toFixed(6)} (within ${s.acc} m)`, at.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }), who]

/** Live photos only, taken inside the page: there is no way to choose a saved picture. Place, time and names are drawn into the photo.
 *  Opening the phone's own camera app would also make Android close the browser on phones that are short of memory. */
export default function CameraView({ title, who, place, onPhoto, onClose }: { title: string; who: string; place: ReturnType<typeof useSpot>; onPhoto: (jpeg: string, spot: Spot) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), video = useRef<HTMLVideoElement>(null), [facing, setFacing] = useState<'environment' | 'user'>('environment'), [ready, setReady] = useState(false), [problem, setProblem] = useState(''), [turn, setTurn] = useState(0), [now, setNow] = useState(new Date())
  useEffect(() => { box.current?.showModal(); const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id) }, [])
  useEffect(() => {
    let off = false, stream: MediaStream | undefined
    setReady(false); setProblem('')
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1600 }, height: { ideal: 1200 } } })
        if (off) return stream.getTracks().forEach(t => t.stop())
        const v = video.current!; v.srcObject = stream; await v.play(); if (!off) setReady(true)
      } catch (e) { if (!off) setProblem((e as Error).name === 'NotAllowedError' ? 'The camera is not allowed for this page. Tap the icon next to the address, choose Permissions, and allow Camera.' : 'The camera did not open. Close other apps that use it, or fill in the form on another phone.') }
    }
    start()
    return () => { off = true; stream?.getTracks().forEach(t => t.stop()) }
  }, [facing, turn])
  const shoot = () => {
    const v = video.current!, s = place.spot!, k = Math.min(1, 1400 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'), g = c.getContext('2d')!
    const w = c.width = Math.round(v.videoWidth * k), h = c.height = Math.round(v.videoHeight * k); g.drawImage(v, 0, 0, w, h)
    const lines = stamp(s, new Date(), who); let size = Math.round(Math.max(w, h) / 38); g.font = `600 ${size}px "Public Sans Variable", sans-serif`
    size = Math.floor(size * Math.min(1, w * .94 / Math.max(...lines.map(l => g.measureText(l).width)))); g.font = `600 ${size}px "Public Sans Variable", sans-serif`
    const step = size * 1.4, high = step * lines.length + size * .8; g.fillStyle = 'rgba(0,0,0,.62)'; g.fillRect(0, h - high, w, high); g.fillStyle = '#fff'; g.textBaseline = 'middle'
    lines.forEach((l, i) => g.fillText(l, w * .03, h - high + size * .4 + step * (i + .5)))
    onPhoto(c.toDataURL('image/jpeg', 0.8), s)
  }
  const wrong = problem || (place.problem === 'denied' ? 'Location is not allowed for this page. Tap the icon next to the address, choose Permissions, and allow Location. Photos cannot be taken without it.' : place.problem === 'off' ? 'Your location was not found. Turn on Location on the phone, and go near a window or outside.' : '')
  return <dialog ref={box} aria-label={title} className="m-0 h-dvh max-h-none w-screen max-w-none bg-black text-white" onClose={onClose}>
    <div className="flex h-full flex-col"><div className="flex min-h-14 items-center justify-between gap-3 pl-4"><b className="font-bold">{title}</b><button className="grid size-14 place-items-center" aria-label="Close the camera" onClick={onClose}><X size={26} /></button></div>
      <div className="relative min-h-0 flex-1"><video ref={video} playsInline muted className={`size-full object-contain ${wrong ? 'invisible' : ''}`} />{!wrong && !ready && <p className="absolute inset-0 grid place-items-center">Opening the camera...</p>}
        {wrong && <div role="alert" className="absolute inset-0 mx-auto grid max-w-md content-center gap-5 p-6"><p>{wrong}</p><button className="inline-flex min-h-13 items-center justify-center gap-2 rounded-lg bg-white px-5 font-bold text-ink" onClick={() => { if (problem) setTurn(n => n + 1); if (place.problem) place.retry() }}><RefreshCw size={20} />Try again</button></div>}</div>
      {!wrong && <><p className="flex min-h-16 items-start gap-2 bg-white/10 px-4 py-2 text-[15px] leading-snug tabular-nums"><MapPin size={18} className="mt-0.5 shrink-0" />{place.ready ? <span>{stamp(place.spot!, now, who).map(l => <span key={l} className="block">{l}</span>)}</span> : place.spot ? `Finding the exact place, within ${place.spot.acc} m so far...` : 'Finding your location...'}</p>
        <div className="grid grid-cols-3 items-center p-5"><span /><button className="mx-auto size-18 rounded-full border-4 border-white bg-white/30 p-1 disabled:opacity-40" aria-label="Take the photo" disabled={!ready || !place.ready} onClick={shoot}><span className="block size-full rounded-full bg-white" /></button><button className="mx-auto flex min-h-13 items-center gap-2 px-2" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}><RefreshCw size={20} />Switch</button></div></>}</div></dialog>
}
