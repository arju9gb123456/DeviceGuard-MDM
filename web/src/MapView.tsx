import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export type Pin = { id: string; lat: number; lng: number; title: string; text: string; stale?: boolean; radius?: number; battery?: number | null; alert?: boolean }
export type Area = { id: string; name: string; lat: number; lng: number; radius_m: number }
type Props = { selected?: string; areas?: Area[]; follow?: boolean; onMapClick?: (lat: number, lng: number) => void; pins: Pin[]; path?: [number, number][]; onPick?: (id: string) => void; className?: string }
let key = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined
/** The key saved in Settings; called before the first map is shown. */
export const setMapsKey = (k: string | null) => { if (k) key = k }
const colour = (p: Pin) => (p.stale ? '#8a938f' : '#0b5d57')
const node = (p: Pin) => { const d = document.createElement('div'), b = document.createElement('strong'); b.textContent = p.title; d.append(b, document.createElement('br'), p.text); return d }

/** The same drawing of a tablet as in the panel. Only numbers go into the HTML. */
const slab = (p: Pin, on: boolean) => L.divIcon({ className: '', iconSize: [24, 32], iconAnchor: [12, 16], html: `<span class="pin ${p.stale ? 'pin-old' : ''} ${on ? 'pin-on' : ''}"><i style="height:${Math.max(6, Number(p.battery) || 0)}%"></i>${p.alert ? '<b></b>' : ''}</span>` })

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
const none: Area[] = []
const label = (name: string) => { const s = document.createElement('span'); s.textContent = name; return s }
const setOf = (pins: Pin[], path: [number, number][] | undefined, areas: Area[]) => pins.map(x => x.id).join() + '|' + (path?.[0] ?? '') + '|' + areas.map(a => a.id).join()

function OpenMap({ selected, pins, path, onPick, onMapClick, follow, areas = none, className = box }: Props) {
  const el = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null!), layer = useRef<L.LayerGroup>(null!), pick = useRef(onPick), click = useRef(onMapClick), fitted = useRef('')
  pick.current = onPick; click.current = onMapClick
  useEffect(() => {
    map.current = L.map(el.current!, { maxZoom: 21 }).setView([23.2599, 77.4126], 11)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map.current)
    map.current.on('click', e => click.current?.(e.latlng.lat, e.latlng.lng))
    L.control.scale({ imperial: false }).addTo(map.current)
    const full = new L.Control({ position: 'topright' })
    full.onAdd = () => { const b = L.DomUtil.create('button', 'btn'); b.type = 'button'; b.textContent = 'Full screen'; L.DomEvent.disableClickPropagation(b); b.onclick = () => document.fullscreenElement ? document.exitFullscreen() : el.current?.requestFullscreen?.(); return b }
    full.addTo(map.current)
    layer.current = L.layerGroup().addTo(map.current)
    fitted.current = ''
    const watch = new ResizeObserver(() => map.current.invalidateSize()); watch.observe(el.current!)
    return () => { watch.disconnect(); Object.assign(map.current, { _animatingZoom: false }).remove() }
  }, [])
  useEffect(() => {
    layer.current.clearLayers()
    for (const a of areas) L.circle([a.lat, a.lng], { radius: a.radius_m, color: '#a83a1c', weight: 2, dashArray: '6 5', fillOpacity: 0.05, interactive: false }).addTo(layer.current), L.tooltip({ permanent: true, direction: 'top' }).setLatLng([a.lat + a.radius_m / 111320, a.lng]).setContent(label(a.name)).addTo(layer.current)
    if (path && path.length > 1) L.polyline(path, { color: '#0b5d57', weight: 3, opacity: 0.6 }).addTo(layer.current)
    for (const p of pins) {
      if (p.radius) L.circle([p.lat, p.lng], { radius: p.radius, color: colour(p), weight: 1, fillOpacity: 0.12, interactive: false }).addTo(layer.current)
      const m = (p.battery === undefined ? L.circleMarker([p.lat, p.lng], { radius: 9, color: '#fff', weight: 2, fillColor: colour(p), fillOpacity: 1 })
        : L.marker([p.lat, p.lng], { icon: slab(p, p.id === selected), alt: p.title, zIndexOffset: p.id === selected ? 1000 : 0 })).bindTooltip(node(p), { permanent: pins.length <= 4 || p.id === selected, direction: 'top', offset: [0, p.battery === undefined ? -8 : -18] }).addTo(layer.current)
      m.on('click', () => pick.current?.(p.id))
    }
    const edges = areas.flatMap(a => { const b = L.latLng(a.lat, a.lng).toBounds(a.radius_m * 2); return [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]] as [number, number][] })
    const placing = !!click.current && areas.length > 0 // choosing an area: show the area, not every tablet
    const all = placing ? edges : [...pins.map(p => [p.lat, p.lng] as [number, number]), ...(path ?? []), ...edges], sig = placing ? String(edges) : setOf(pins, path, areas)
    if (all.length && fitted.current !== sig) { map.current.fitBounds(L.latLngBounds(all), { padding: [40, 40], maxZoom: 18 }); fitted.current = sig }
    else if (follow && pins[0] && !map.current.getBounds().pad(-0.2).contains([pins[0].lat, pins[0].lng])) map.current.panTo([pins[0].lat, pins[0].lng])
  }, [pins, path, areas, follow, selected])
  const spot = pins.find(p => p.id === selected), chosen = useRef(selected)
  useEffect(() => { if (chosen.current && selected !== chosen.current && spot) map.current.flyTo([spot.lat, spot.lng], Math.max(map.current.getZoom(), 15), { duration: 0.8, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches }); chosen.current = selected }, [selected, spot])
  return <div ref={el} className={className} />
}

function GoogleMap({ selected, pins, path, onPick, onMapClick, follow, areas = none, className = box }: Props) {
  const el = useRef<HTMLDivElement>(null), pick = useRef(onPick), click = useRef(onMapClick), fitted = useRef('')
  const [map, setMap] = useState<google.maps.Map | null>(null), [error, setError] = useState('')
  pick.current = onPick; click.current = onMapClick
  useEffect(() => {
    let live = true
    loadGoogle().then(() => live && setMap(new google.maps.Map(el.current!, { center: { lat: 23.2599, lng: 77.4126 }, zoom: 11, streetViewControl: false, mapTypeControl: true })), e => live && setError(e.message))
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (!map) return
    const info = new google.maps.InfoWindow(), drawn: { setMap(m: null): void }[] = [], bounds = new google.maps.LatLngBounds()
    const tap = map.addListener('click', (e: google.maps.MapMouseEvent) => e.latLng && click.current?.(e.latLng.lat(), e.latLng.lng()))
    for (const a of areas) { const c = new google.maps.Circle({ map, center: a, radius: a.radius_m, strokeColor: '#a83a1c', strokeWeight: 2, fillOpacity: 0.05, clickable: false }); drawn.push(c); bounds.union(c.getBounds()!) }
    if (path && path.length > 1) drawn.push(new google.maps.Polyline({ map, path: path.map(([lat, lng]) => ({ lat, lng })), strokeColor: '#0b5d57', strokeWeight: 3, strokeOpacity: 0.6 }))
    path?.forEach(([lat, lng]) => bounds.extend({ lat, lng }))
    for (const p of pins) {
      const m = new google.maps.Marker({ map, position: p, title: p.title, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: colour(p), fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } })
      m.addListener('click', () => { if (pick.current) pick.current(p.id); else { info.setContent(node(p)); info.open({ map, anchor: m }) } })
      drawn.push(m); bounds.extend(p)
    }
    const sig = setOf(pins, path, areas)
    if (!bounds.isEmpty() && fitted.current !== sig) { map.fitBounds(bounds, 40); google.maps.event.addListenerOnce(map, 'idle', () => { if ((map.getZoom() ?? 0) > 18) map.setZoom(18) }); fitted.current = sig }
    else if (follow && pins[0]) map.panTo(pins[0])
    return () => { tap.remove(); info.close(); drawn.forEach(d => d.setMap(null)) }
  }, [map, pins, path, areas, follow])
  const spot = pins.find(p => p.id === selected), chosen = useRef(selected)
  useEffect(() => { if (map && chosen.current && selected !== chosen.current && spot) { map.panTo(spot); if ((map.getZoom() ?? 0) < 15) map.setZoom(15) } chosen.current = selected }, [map, selected, spot])
  return error ? <div className={`${className} grid place-items-center text-bad`}>{error}. Check the API key and its website restriction.</div> : <div ref={el} className={className} />
}
