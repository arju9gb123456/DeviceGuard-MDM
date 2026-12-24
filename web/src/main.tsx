import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ArrowLeftRight, Bell, FileDown, History, LayoutDashboard, LogOut, MapPinned, Menu, MonitorPlay, Radar, Search, Send, Settings as Gear, ShieldCheck, TabletSmartphone, Users } from 'lucide-react'
import '@fontsource-variable/public-sans'
import './index.css'
import { clientDemo, db, demoLink, explain, isDemo, leaveDemo, type Profile, type Settings } from './api'
import { Field, Me, Toasts, forget, useList } from './ui'
import { setMapsKey } from './MapView'
import Finder from './Finder'
import Areas from './pages/Areas'
import Overview from './pages/Overview'
import Devices from './pages/Devices'
import DevicePage from './pages/DevicePage'
import MapPage from './pages/MapPage'
import Employees from './pages/Employees'
import Policies from './pages/Policies'
import { Alerts, AuditLog, Commands } from './pages/Logs'
import Handovers from './pages/Handovers'
import Reports from './pages/Reports'
import SettingsPage from './pages/SettingsPage'

const base = import.meta.env.BASE_URL
const nav = [
  ['Tablets', [['/', 'Overview', LayoutDashboard], ['/devices', 'All tablets', TabletSmartphone], ['/map', 'Map', MapPinned], ['/areas', 'Areas', Radar], ['/employees', 'Employees', Users], ['/handovers', 'Handovers', ArrowLeftRight]]],
  ['Control', [['/policies', 'Policies', ShieldCheck], ['/commands', 'Commands', Send], ['/alerts', 'Alerts', Bell]]],
  ['Records', [['/reports', 'Reports', FileDown], ['/audit', 'Audit log', History], ['/settings', 'Settings', Gear]]],
] as const

function Shell({ me, out }: { me: Profile; out: () => void }) {
  const [open, setOpen] = useState(false), [finding, setFinding] = useState(false), at = useLocation()
  const alerts = useList<{ id: number }>('alerts', { isNull: 'resolved_at' }).data?.length ?? 0
  useEffect(() => { setOpen(false); scrollTo(0, 0) }, [at.pathname])
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinding(true) } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  return <div className="min-h-dvh lg:pl-60">
    <aside className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col overflow-y-auto bg-side text-white transition-transform lg:visible lg:translate-x-0 ${open ? '' : 'invisible -translate-x-full'}`}>
      <Link to="/" className="flex items-center gap-2.5 px-5 pt-5 pb-5 text-xl font-bold tracking-tight"><span className="grid size-9 place-items-center rounded-[6px] bg-white"><img src={base + 'logo.svg'} alt="" className="size-7" /></span>DeviceGuard</Link>
      <button className="mx-4 mb-5 flex min-h-10 items-center gap-2 rounded-[5px] bg-white/10 px-3 text-left text-[#cfe0dc] hover:bg-white/15" onClick={() => { setOpen(false); setFinding(true) }}><Search size={17} />Find a tablet<kbd className="ml-auto hidden font-sans text-sm lg:inline">Ctrl K</kbd></button>
      <nav className="flex-1 pr-4">{nav.map(([group, links]) => <div key={group} className="mb-5"><h2 className="mb-1 px-5 text-sm text-[#93b3ad]">{group}</h2>{links.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-10 items-center gap-3 rounded-r-full pr-3 pl-5 ${isActive ? 'bg-white font-semibold text-brand' : 'text-[#dcebe7] hover:bg-white/10'}`}><Icon size={18} strokeWidth={1.9} />{label}{to === '/alerts' && alerts > 0 && <span className="ml-auto grid min-w-6 place-items-center rounded-full bg-amber px-1.5 text-sm font-bold text-ink tabular-nums">{alerts}</span>}</NavLink>)}</div>)}</nav>
      <div className="border-t border-white/15 px-5 py-4 text-sm"><p className="truncate font-medium">{me.full_name || me.email}</p><p className="text-[#93b3ad]">{{ super_admin: 'Super admin', admin: 'Admin', viewer: 'Viewer', pending: '' }[me.role]}</p>{!isDemo && <a href={demoLink} target="_blank" rel="noopener" className="mt-1 flex min-h-10 items-center gap-2 hover:underline"><MonitorPlay size={16} />Client demo</a>}{!isDemo && <button className="flex min-h-10 items-center gap-2 hover:underline" onClick={out}><LogOut size={16} />Sign out</button>}<p className="mt-2 text-[#93b3ad]">Made by Arjun Ahirwar</p></div>
    </aside>
    {open && <button aria-label="Close menu" className="fixed inset-0 z-20 bg-ink/50 lg:hidden" onClick={() => setOpen(false)} />}
    <header className="sticky top-0 z-10 flex items-center gap-1 border-b border-line bg-white px-2 py-1.5 lg:hidden"><button className="grid size-10 place-items-center rounded-md" aria-label="Open menu" onClick={() => setOpen(true)}><Menu /></button><Link to="/" className="flex items-center gap-2 text-lg font-bold tracking-tight"><img src={base + 'logo.svg'} alt="" className="size-6" />DeviceGuard</Link><button className="ml-auto grid size-10 place-items-center rounded-md" aria-label="Find a tablet" onClick={() => setFinding(true)}><Search size={20} /></button>{alerts > 0 && <Link to="/alerts" className="mr-1 flex min-h-10 items-center gap-1.5 px-2 font-medium"><Bell size={18} /><span className="rounded-full bg-amber px-2 text-sm font-bold tabular-nums">{alerts}</span><span className="sr-only">open alerts</span></Link>}</header>
    {isDemo && <p className="flex flex-wrap items-center justify-center gap-x-4 bg-warn-soft px-4 py-1.5 text-center text-warn">{clientDemo ? <>Demo with sample tablets<button className="min-h-8 font-medium underline" onClick={leaveDemo}>Leave demo</button></> : 'Demo mode with sample data. Add your Supabase URL and key to use real tablets.'}</p>}
    {finding && <Finder pages={nav.flatMap(([, links]) => links.map(([to, label]) => [to, label] as [string, string]))} onClose={() => setFinding(false)} />}
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><Routes>
      <Route path="/" element={<Overview />} /><Route path="/devices" element={<Devices />} /><Route path="/devices/:id" element={<DevicePage />} /><Route path="/map" element={<MapPage />} />
      <Route path="/areas" element={<Areas />} /><Route path="/employees" element={<Employees />} /><Route path="/policies" element={<Policies />} /><Route path="/commands" element={<Commands />} /><Route path="/alerts" element={<Alerts />} />
      <Route path="/handovers" element={<Handovers />} /><Route path="/reports" element={<Reports />} /><Route path="/audit" element={<AuditLog />} /><Route path="/settings" element={<SettingsPage />} /><Route path="*" element={<Navigate to="/" replace />} />
    </Routes></main>
  </div>
}

function Login({ done }: { done: () => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await db.signIn(email.trim(), password); done() } catch (x) { setError(explain(x)) } setBusy(false) }
  return <main className="grid min-h-dvh bg-white lg:grid-cols-[1.1fr_1fr]">
    <div className="relative flex min-h-44 flex-col justify-end overflow-hidden bg-side p-6 text-white lg:p-12">
      <svg viewBox="5 6 52 52" aria-hidden="true" className="absolute -top-6 -right-10 h-60 lg:-top-[6%] lg:-right-[12%] lg:h-[112%]"><rect x="9" y="6" width="12" height="52" rx="4" fill="#0b5d57" /><path d="M27 10.5a21.5 21.5 0 0 1 0 43" fill="none" stroke="#0b5d57" strokeWidth="9" /><path d="M27 23.5a8.500 8.500 0 0 1 0 17Z" fill="#f2a33a" /></svg>
      <p className="relative max-w-md text-2xl leading-tight font-bold tracking-tight lg:text-5xl">Know where every tablet is.</p>
    </div>
    <div className="flex items-start justify-center p-6 lg:items-center"><form onSubmit={go} className="w-full max-w-sm space-y-5"><div className="flex items-center gap-2.5 text-xl font-bold tracking-tight"><img src={base + 'logo.svg'} alt="" className="size-8" />DeviceGuard</div><h1 className="text-3xl font-bold">Sign in</h1>
      <Field label="Email"><input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
      <Field label="Password"><input className="field" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
      {error && <p role="alert" className="text-bad">{error}</p>}<button className="btn btn-main min-h-11 w-full" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button><p className="text-mute">Just looking? <a className="text-brand underline" href={demoLink}>See the demo with sample tablets</a></p></form></div></main>
}

function App() {
  const [me, setMe] = useState<Profile | null | undefined>(undefined), [error, setError] = useState('')
  const load = async () => { try { setError(''); const id = await db.session(); if (id) setMapsKey((await db.list<Settings>('settings'))[0]?.google_maps_key ?? null); setMe(id ? (await db.list<Profile>('profiles', { eq: { id } }))[0] ?? null : null) } catch (e) { setError(explain(e)) } }
  const out = async () => { await db.signOut(); forget(); setMe(null) }
  useEffect(() => { load() }, [])
  if (error) return <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center"><p className="text-bad">{error}</p><button className="btn" onClick={load}>Try again</button></main>
  if (me === undefined) return <p className="p-10 text-center text-mute">Loading...</p>
  if (!me) return <Login done={load} />
  if (me.role === 'pending') return <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center"><h1 className="text-xl font-semibold">Waiting for approval</h1><p className="text-mute">A super admin must give {me.email} a role under Settings.</p><button className="btn" onClick={load}>Check again</button><button className="btn" onClick={out}>Sign out</button></main>
  return <Me.Provider value={me}><Shell me={me} out={out} /></Me.Provider>
}
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter basename={import.meta.env.BASE_URL}><App /><Toasts /></BrowserRouter></StrictMode>)
