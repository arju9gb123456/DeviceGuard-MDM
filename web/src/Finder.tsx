import { useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Device } from './api'
import { Modal, useList } from './ui'

/** Jump to any tablet or page by typing (Ctrl+K). */
export default function Finder({ pages, onClose }: { pages: [string, string][]; onClose: () => void }) {
  const devices = useList<Device>('device_overview', { order: 'name' }, 0).data ?? [], go = useNavigate(), [find, setFind] = useState(''), [at, setAt] = useState(0)
  const hits = [...devices.map(d => ({ to: '/devices/' + d.id, label: d.name, more: [d.staff.join(', ') || 'Nobody assigned', d.asset_tag].filter(Boolean).join(', ') })), ...pages.map(([to, label]) => ({ to, label, more: 'Page' }))]
    .filter(h => `${h.label} ${h.more}`.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 12)
  const open = (to?: string) => { if (to) { onClose(); go(to) } }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) setAt(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length) }
    if (e.key === 'Enter') { e.preventDefault(); open(hits[at]?.to) }
  }
  return <Modal title="Find" onClose={onClose}><input className="field" autoFocus role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={hits[at] ? 'hit' + at : undefined} aria-label="Tablet, employee or page" placeholder="Tablet, employee or page" value={find} onChange={e => { setFind(e.target.value); setAt(0) }} onKeyDown={key} />
    <ul id="hits" role="listbox" aria-label="Results" className="mt-3 max-h-[50dvh] overflow-y-auto">{hits.map((h, i) => <li key={h.to} id={'hit' + i} role="option" aria-selected={i === at} className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[5px] px-3 ${i === at ? 'bg-brand-soft' : ''}`} onMouseMove={() => setAt(i)} onClick={() => open(h.to)}><span className="font-medium">{h.label}</span><span className="truncate text-sm text-mute">{h.more}</span></li>)}</ul>
    {!hits.length && <p className="px-3 py-4 text-mute">Nothing matches "{find}".</p>}</Modal>
}
