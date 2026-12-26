import { useEffect, useRef, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'

/** Takes the photo inside the page. Opening the phone's own camera app makes Android close the browser on phones that are short of memory, and then the sign-in and the photos are gone. */
export default function CameraView({ title, onPhoto, onFile, onClose }: { title: string; onPhoto: (jpeg: string) => void; onFile: (f?: File) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), video = useRef<HTMLVideoElement>(null), [facing, setFacing] = useState<'environment' | 'user'>('environment'), [ready, setReady] = useState(false), [problem, setProblem] = useState('')
  useEffect(() => { box.current?.showModal() }, [])
  useEffect(() => {
    let off = false, stream: MediaStream | undefined
    setReady(false); setProblem('')
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1600 }, height: { ideal: 1200 } } })
        if (off) return stream.getTracks().forEach(t => t.stop())
        const v = video.current!; v.srcObject = stream; await v.play(); if (!off) setReady(true)
      } catch (e) { if (!off) setProblem((e as Error).name === 'NotAllowedError' ? 'The camera is not allowed for this page. Tap the icon next to the address, choose Permissions, and allow Camera. Then try again.' : 'The camera did not open. Close other apps that use it, then try again.') }
    }
    start()
    return () => { off = true; stream?.getTracks().forEach(t => t.stop()) }
  }, [facing])
  const shoot = () => {
    const v = video.current!, k = Math.min(1, 1400 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    onPhoto(c.toDataURL('image/jpeg', 0.8))
  }
  return <dialog ref={box} aria-label={title} className="m-0 h-dvh max-h-none w-screen max-w-none bg-black text-white" onClose={onClose}>
    <div className="flex h-full flex-col"><div className="flex min-h-14 items-center justify-between gap-3 pl-4"><b className="font-bold">{title}</b><button className="grid size-14 place-items-center" aria-label="Close the camera" onClick={onClose}><X size={26} /></button></div>
      <div className="relative min-h-0 flex-1">{!problem && <video ref={video} playsInline muted className="size-full object-contain" />}{!problem && !ready && <p className="absolute inset-0 grid place-items-center">Opening the camera...</p>}
        {problem && <div role="alert" className="mx-auto grid h-full max-w-md content-center gap-5 p-6"><p>{problem}</p><label className="relative inline-flex min-h-13 items-center justify-center rounded-lg bg-white px-5 font-bold text-ink focus-within:outline-3 focus-within:outline-amber"><input type="file" accept="image/*" capture="environment" className="absolute inset-0 size-full opacity-0" onChange={e => onFile(e.target.files?.[0])} />Use the phone's camera app</label></div>}</div>
      {!problem && <div className="grid grid-cols-3 items-center p-5"><span /><button className="mx-auto size-18 rounded-full border-4 border-white bg-white/30 p-1 disabled:opacity-40" aria-label="Take the photo" disabled={!ready} onClick={shoot}><span className="block size-full rounded-full bg-white" /></button><button className="mx-auto flex min-h-13 items-center gap-2 px-2" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}><RefreshCw size={20} />Switch</button></div>}</div></dialog>
}
