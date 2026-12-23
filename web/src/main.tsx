import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Bell, FileDown, History, LayoutDashboard, LogOut, MapPinned, Menu, Radar, Send, Settings as Gear, ShieldCheck, TabletSmartphone, Users } from 'lucide-react'
import '@fontsource-variable/public-sans'
import './index.css'
import { db, explain, isDemo, type Profile, type Settings } from './api'
import { Field, Me, Toasts, useList } from './ui'
import { setMapsKey } from './MapView'
import Areas from './pages/Areas'
import Overview from './pages/Overview'
import Devices from './pages/Devices'
import DevicePage from './pages/DevicePage'
import MapPage from './pages/MapPage'
import Employees from './pages/Employees'
import Policies from './pages/Policies'
import { Alerts, AuditLog, Commands } from './pages/Logs'
import Reports from './pages/Reports'
import SettingsPage from './pages/SettingsPage'

const nav = [
  ['/', 'Overview', LayoutDashboard], ['/devices', 'Tablets', TabletSmartphone], ['/map', 'Map', MapPinned], ['/areas', 'Areas', Radar], ['/employees', 'Employees', Users], ['/policies', 'Policies', ShieldCheck],
  ['/commands', 'Commands', Send], ['/alerts', 'Alerts', Bell], ['/reports', 'Reports', FileDown], ['/audit', 'Audit log', History], ['/settings', 'Settings', Gear],
] as const

function Shell({ me, out }: { me: Profile; out: () => void }) {
  const [open, setOpen] = useState(false), at = useLocation()
  const alerts = useList<{ id: number }>('alerts', { isNull: 'resolved_at' }).data?.length ?? 0
  useEffect(() => { setOpen(false); scrollTo(0, 0) }, [at.pathname])
  return <div className="min-h-dvh lg:pl-56">
    <aside className={`fixed inset-y-0 left-0 z-30 flex w-56 flex-col overflow-y-auto bg-side text-white transition-transform lg:visible lg:translate-x-0 ${open ? '' : 'invisible -translate-x-full'}`}>
      <div className="flex items-center gap-2.5 px-5 py-5 text-lg font-semibold"><img src={import.meta.env.BASE_URL + 'icon.svg'} alt="" className="size-7" />DeviceGuard</div>
      <nav className="flex-1 px-2.5">{nav.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `mb-0.5 flex min-h-10 items-center gap-3 rounded-md px-3 ${isActive ? 'bg-white/14 font-medium' : 'text-white/80 hover:bg-white/8'}`}><Icon size={18} />{label}{to === '/alerts' && alerts > 0 && <span className="ml-auto rounded bg-[#e9b7a6] px-1.5 text-sm font-semibold text-side">{alerts}</span>}</NavLink>)}</nav>
      <div className="px-5 py-4 text-sm text-white/75"><p className="truncate">{me.full_name || me.email}</p>{!isDemo && <button className="mt-1 flex min-h-10 items-center gap-2 hover:text-white" onClick={out}><LogOut size={16} />Sign out</button>}<p className="mt-2">Made by Arjun Ahirwar</p></div>
    </aside>
    {open && <button aria-label="Close menu" className="fixed inset-0 z-20 bg-ink/50 lg:hidden" onClick={() => setOpen(false)} />}
    <header className="sticky top-0 z-10 flex items-center gap-2 bg-side px-2 py-1.5 text-white lg:hidden"><button className="grid size-10 place-items-center" aria-label="Open menu" onClick={() => setOpen(true)}><Menu /></button><span className="font-semibold">DeviceGuard</span></header>
    {isDemo && <p className="bg-warn-soft px-4 py-2 text-center text-sm text-warn">Demo mode with sample data. Add your Supabase URL and key to use real tablets.</p>}
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><Routes>
      <Route path="/" element={<Overview />} /><Route path="/devices" element={<Devices />} /><Route path="/devices/:id" element={<DevicePage />} /><Route path="/map" element={<MapPage />} />
      <Route path="/areas" element={<Areas />} /><Route path="/employees" element={<Employees />} /><Route path="/policies" element={<Policies />} /><Route path="/commands" element={<Commands />} /><Route path="/alerts" element={<Alerts />} />
      <Route path="/reports" element={<Reports />} /><Route path="/audit" element={<AuditLog />} /><Route path="/settings" element={<SettingsPage />} /><Route path="*" element={<Navigate to="/" replace />} />
    </Routes></main>
  </div>
}

function Login({ done }: { done: () => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await db.signIn(email.trim(), password); done() } catch (x) { setError(explain(x)) } setBusy(false) }
  return <main className="grid min-h-dvh place-items-center bg-side p-4"><form onSubmit={go} className="w-full max-w-sm space-y-4 rounded-lg bg-white p-6"><div className="flex items-center gap-3"><img src={import.meta.env.BASE_URL + 'icon.svg'} alt="" className="size-9" /><h1 className="text-xl font-semibold">Sign in to DeviceGuard</h1></div>
    <Field label="Email"><input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
    <Field label="Password"><input className="field" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
    {error && <p role="alert" className="text-bad">{error}</p>}<button className="btn btn-main w-full" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button></form></main>
}

function App() {
  const [me, setMe] = useState<Profile | null | undefined>(undefined), [error, setError] = useState('')
  const load = async () => { try { setError(''); const id = await db.session(); if (id) setMapsKey((await db.list<Settings>('settings'))[0]?.google_maps_key ?? null); setMe(id ? (await db.list<Profile>('profiles', { eq: { id } }))[0] ?? null : null) } catch (e) { setError(explain(e)) } }
  const out = async () => { await db.signOut(); setMe(null) }
  useEffect(() => { load() }, [])
  if (error) return <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center"><p className="text-bad">{error}</p><button className="btn" onClick={load}>Try again</button></main>
  if (me === undefined) return <p className="p-10 text-center text-mute">Loading...</p>
  if (!me) return <Login done={load} />
  if (me.role === 'pending') return <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center"><h1 className="text-xl font-semibold">Waiting for approval</h1><p className="text-mute">A super admin must give {me.email} a role under Settings.</p><button className="btn" onClick={load}>Check again</button><button className="btn" onClick={out}>Sign out</button></main>
  return <Me.Provider value={me}><Shell me={me} out={out} /></Me.Provider>
}
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter basename={import.meta.env.BASE_URL}><App /><Toasts /></BrowserRouter></StrictMode>)
