import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export type Pin = { id: string; lat: number; lng: number; title: string; text: string; stale?: boolean; radius?: number }
type Props = { pins: Pin[]; path?: [number, number][]; onPick?: (id: string) => void; className?: string }
const key = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined
const colour = (p: Pin) => (p.stale ? '#8a938f' : '#0b5d57')
const node = (p: Pin) => { const d = document.createElement('div'), b = document.createElement('strong'); b.textContent = p.title; d.append(b, document.createElement('br'), p.text); return d }

let loading: Promise<void> | null = null
const loadGoogle = () => (loading ??= new Promise((ok, no) => {
  (window as unknown as Record<string, unknown>).__dgMaps = ok
  const s = document.createElement('script')
  s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key!)}&loading=async&callback=__dgMaps`; s.async = true; s.onerror = () => { loading = null; no(new Error('Google Maps did not load')) }
  document.head.append(s)
}))

/** Google Maps when a key is set, otherwise OpenStreetMap. The view is fitted only when the set of pins changes. */
export default function MapView(p: Props) { return key ? <GoogleMap {...p} /> : <OpenMap {...p} /> }
const box = 'h-96 w-full rounded-lg bg-[#e6eae6]'
const setOf = (pins: Pin[], path?: [number, number][]) => pins.map(x => x.id).join() + '|' + (path?.length ?? 0) + (path?.[0] ?? '')

function OpenMap({ pins, path, onPick, className = box }: Props) {
  const el = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null!), layer = useRef<L.LayerGroup>(null!), pick = useRef(onPick), fitted = useRef('')
  pick.current = onPick
  useEffect(() => {
    map.current = L.map(el.current!, { maxZoom: 21 }).setView([23.2599, 77.4126], 11)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, detectRetina: true, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map.current)
    L.control.scale({ imperial: false }).addTo(map.current)
    const full = new L.Control({ position: 'topright' })
    full.onAdd = () => { const b = L.DomUtil.create('button', 'btn'); b.type = 'button'; b.textContent = 'Full screen'; L.DomEvent.disableClickPropagation(b); b.onclick = () => document.fullscreenElement ? document.exitFullscreen() : el.current?.requestFullscreen?.(); return b }
    full.addTo(map.current)
    layer.current = L.layerGroup().addTo(map.current)
    fitted.current = ''
    const watch = new ResizeObserver(() => map.current.invalidateSize()); watch.observe(el.current!)
    return () => { watch.disconnect(); map.current.remove() }
  }, [])
  useEffect(() => {
    layer.current.clearLayers()
    if (path && path.length > 1) L.polyline(path, { color: '#0b5d57', weight: 3, opacity: 0.6 }).addTo(layer.current)
    for (const p of pins) {
      if (p.radius) L.circle([p.lat, p.lng], { radius: p.radius, color: colour(p), weight: 1, fillOpacity: 0.12, interactive: false }).addTo(layer.current)
      const m = L.circleMarker([p.lat, p.lng], { radius: 9, color: '#fff', weight: 2, fillColor: colour(p), fillOpacity: 1 }).bindTooltip(node(p), { permanent: pins.length <= 12, direction: 'top', offset: [0, -8] }).addTo(layer.current)
      m.on('click', () => pick.current?.(p.id))
    }
    const all = [...pins.map(p => [p.lat, p.lng] as [number, number]), ...(path ?? [])], sig = setOf(pins, path)
    if (all.length && fitted.current !== sig) { map.current.fitBounds(L.latLngBounds(all), { padding: [40, 40], maxZoom: 18 }); fitted.current = sig }
  }, [pins, path])
  return <div ref={el} className={className} />
}

function GoogleMap({ pins, path, onPick, className = box }: Props) {
  const el = useRef<HTMLDivElement>(null), pick = useRef(onPick), fitted = useRef('')
  const [map, setMap] = useState<google.maps.Map | null>(null), [error, setError] = useState('')
  pick.current = onPick
  useEffect(() => {
    let live = true
    loadGoogle().then(() => live && setMap(new google.maps.Map(el.current!, { center: { lat: 23.2599, lng: 77.4126 }, zoom: 11, streetViewControl: false, mapTypeControl: true })), e => live && setError(e.message))
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (!map) return
    const info = new google.maps.InfoWindow(), drawn: { setMap(m: null): void }[] = [], bounds = new google.maps.LatLngBounds()
    if (path && path.length > 1) drawn.push(new google.maps.Polyline({ map, path: path.map(([lat, lng]) => ({ lat, lng })), strokeColor: '#0b5d57', strokeWeight: 3, strokeOpacity: 0.6 }))
    path?.forEach(([lat, lng]) => bounds.extend({ lat, lng }))
    for (const p of pins) {
      const m = new google.maps.Marker({ map, position: p, title: p.title, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: colour(p), fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } })
      m.addListener('click', () => { if (pick.current) pick.current(p.id); else { info.setContent(node(p)); info.open({ map, anchor: m }) } })
      drawn.push(m); bounds.extend(p)
    }
    const sig = setOf(pins, path)
    if (!bounds.isEmpty() && fitted.current !== sig) { map.fitBounds(bounds, 40); google.maps.event.addListenerOnce(map, 'idle', () => { if ((map.getZoom() ?? 0) > 18) map.setZoom(18) }); fitted.current = sig }
    return () => { info.close(); drawn.forEach(d => d.setMap(null)) }
  }, [map, pins, path])
  return error ? <div className={`${className} grid place-items-center text-bad`}>{error}. Check the API key and its website restriction.</div> : <div ref={el} className={className} />
}
