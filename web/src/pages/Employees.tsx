import { useEffect, useState, type FormEvent } from 'react'
import { Plus, Upload, X } from 'lucide-react'
import { db, explain, type Device, type Employee, type Staff } from '../api'
import { Check, Confirm, Field, Head, Loaded, Modal, Pick, Tag, run, useList, useMe } from '../ui'

export default function Employees() {
  const q = useList<Employee>('employees', { order: 'name' }), devices = useList<Device>('device_overview', { order: 'name' }, 60000), staff = useList<Staff>('tablet_staff', { limit: 20000 }, 60000), { canManage } = useMe(), [find, setFind] = useState(''), [edit, setEdit] = useState<Partial<Employee> | null>(null), [many, setMany] = useState(false)
  const [pins, setPins] = useState<string[] | null>(null)
  const loadPins = () => { db.rpc<string[]>('employees_with_pin').then(setPins, () => setPins(null)) }
  useEffect(loadPins, [])
  const free = (devices.data ?? []).filter(d => d.enrollment_state !== 'revoked'), ids = (e: string) => (staff.data ?? []).filter(s => s.employee_id === e).map(s => s.device_id), of = (e: string) => { const mine = ids(e); return free.filter(d => mine.includes(d.id)) }
  const rows = q.data && q.data.filter(e => `${e.name} ${e.code} ${e.department ?? ''} ${of(e.id).map(d => d.name).join(' ')}`.toLowerCase().includes(find.toLowerCase()))
  const allot = async (e: Employee, d: Device, on: boolean) => { await run(() => db.rpc('set_employee_tablets', { p_employee: e.id, p_devices: on ? [...ids(e.id), d.id] : ids(e.id).filter(x => x !== d.id) }), on ? `${e.name} can now use ${d.name}` : `${d.name} removed from ${e.name}`); staff.reload(); devices.reload() }
  const again = () => { q.reload(); devices.reload(); staff.reload(); loadPins() }
  return <><Head title="Employees" sub="Employees sign in to the handover page with their ID and PIN, and see only their own tablets. One tablet can be shared by several people.">{canManage && <><button className="btn" onClick={() => setMany(true)}><Upload size={17} />Add many</button><button className="btn btn-main" onClick={() => setEdit({ active: true })}><Plus size={18} />Add employee</button></>}</Head>
    <div className="card"><div className="border-b border-line p-3"><input className="field max-w-xs" aria-label="Search employees" placeholder="Name, ID, department or tablet" value={find} onChange={e => setFind(e.target.value)} /></div><div className="overflow-x-auto"><Loaded q={{ ...q, data: rows }} empty={q.data?.length ? 'No employee matches this search.' : 'No employees yet.'}>{es => <table className="tbl"><thead><tr><th>Name</th><th>ID</th><th>Department</th><th>Tablets</th><th></th></tr></thead><tbody>{es.map(e => <tr key={e.id}>
      <td className="font-medium">{e.name} {!e.active && <Tag tone="off">Inactive</Tag>}{e.active && pins && !pins.includes(e.id) && <Tag tone="warn">No PIN</Tag>}{e.phone && <span className="block text-sm font-normal text-mute">{e.phone}</span>}</td><td>{e.code}</td><td>{e.department ?? '-'}</td>
      <td><span className="flex flex-wrap items-center gap-1.5">{of(e.id).map(d => <span key={d.id} className="inline-flex min-h-9 items-center rounded-[5px] bg-brand-soft pl-2.5 font-medium text-brand">{d.name}{d.employee_id === e.id && <span className="ml-1.5 font-normal">has it now</span>}{canManage ? <button className="grid size-9 place-items-center rounded-[5px] hover:bg-white" aria-label={`Remove ${d.name} from ${e.name}`} onClick={() => allot(e, d, false)}><X size={15} /></button> : <span className="w-2.5" />}</span>)}
        {canManage && e.active && staff.data && <select className="field min-h-9 w-auto py-0" aria-label={`Add a tablet for ${e.name}`} value="" onChange={x => allot(e, free.find(y => y.id === x.target.value)!, true)}><option value="">Add tablet</option>{free.filter(d => !of(e.id).includes(d)).map(d => <option key={d.id} value={d.id}>{d.name} ({people(d)})</option>)}</select>}</span></td>
      <td className="text-right">{canManage && <button className="btn" onClick={() => setEdit(e)}>Edit</button>}</td></tr>)}</tbody></table>}</Loaded></div></div>
    {edit && <Editor e={edit} tablets={free} had={edit.id ? of(edit.id).map(d => d.id) : []} onClose={() => { setEdit(null); again() }} />}{many && <Many onClose={() => { setMany(false); again() }} />}</>
}

const people = (d: Device) => d.staff.length === 1 ? '1 person' : `${d.staff.length} people`
const order = ['code', 'name', 'phone', 'department', 'pin', 'tablet'] as const
type Row = Record<typeof order[number], string>
/** Rows copied from Excel (tabs) or written with commas; a heading row is skipped. */
const parse = (text: string): Row[] => text.split(/\r?\n/).filter(l => l.trim()).map(l => { const tab = l.includes('\t'), c = l.split(tab ? '\t' : ','); if (!tab) c[5] = c.slice(5).join(';'); return Object.fromEntries(order.map((k, i) => [k, (c[i] ?? '').trim()])) as Row }).filter((r, i) => i > 0 || !/^(id|code|employee ?(id|code)?)$/i.test(r.code))
function Many({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [out, setOut] = useState<{ ok: number; bad: { row: number; code: string; why: string }[] } | null>(null), rows = parse(text)
  const save = async () => { setBusy(true); setError(''); try { const r = await db.rpc<{ ok: number; bad: { row: number; code: string; why: string }[] }>('import_employees', { p_rows: rows }); setOut(r); if (r.bad.length) { const wrong = new Set(r.bad.map(b => b.row)); setText(rows.filter((_, i) => wrong.has(i + 1)).map(x => order.map(k => x[k]).join('\t')).join('\n')) } else setText('') } catch (e) { setError(explain(e)) } setBusy(false) }
  return <Modal wide title="Add many employees" onClose={onClose}><p className="mb-2">Copy the rows from Excel and paste them here, with the columns in this order:</p><p className="mb-3 rounded-[5px] bg-paper p-3 font-medium">ID, Name, Phone, Department, PIN, Tablets</p>
    <textarea className="field font-mono text-sm" rows={8} aria-label="Employees" placeholder={'E101\tRavi Verma\t9876543210\tReception\t482913\tTab 05; Tab 06'} value={text} onChange={e => { setText(e.target.value); setOut(null) }} />
    <p className="my-3 text-sm text-mute">PIN: 6 to 12 digits. Tablets: names as in the panel, several separated by ; or empty. Use the same tablet for everyone who shares it. An ID that is already here is updated.</p>
    {out && <div role="status" className={`mb-3 rounded-[5px] p-3 ${out.bad.length ? 'bg-warn-soft text-warn' : 'bg-brand-soft text-brand'}`}><b className="font-semibold">{out.ok} saved.</b>{out.bad.length > 0 && <> {out.bad.length} still in the box, please correct:<ul className="mt-1 list-disc pl-5">{out.bad.slice(0, 20).map(b => <li key={b.row}>{b.code || `Row ${b.row}`}: {b.why}</li>)}</ul></>}</div>}{error && <p role="alert" className="mb-3 text-bad">{error}</p>}
    <button className="btn btn-main w-full" disabled={!rows.length || busy || rows.length > 500} onClick={save}>{busy ? 'Saving...' : rows.length > 500 ? 'At most 500 rows at once' : `Save ${rows.length} employees`}</button></Modal>
}

function Editor({ e, tablets, had, onClose }: { e: Partial<Employee>; tablets: Device[]; had: string[]; onClose: () => void }) {
  const [f, set] = useState({ name: e.name ?? '', code: e.code ?? '', phone: e.phone ?? '', department: e.department ?? '', active: e.active ?? true }), [mine, setMine] = useState(had), [pin, setPin] = useState(''), [error, setError] = useState(''), [id, setId] = useState(e.id), [del, setDel] = useState(false)
  const save = async (ev: FormEvent) => {
    ev.preventDefault(); setError('')
    const row = { ...f, name: f.name.trim(), code: f.code.trim().toUpperCase(), phone: f.phone.trim() || null, department: f.department.trim() || null }
    try { let to = id; if (to) await db.update('employees', [to], row); else { to = await db.insert('employees', row); setId(to) } if (pin) await db.rpc('set_employee_pin', { p_employee: to, p_pin: pin }); if ([...mine].sort().join() !== [...had].sort().join()) await db.rpc('set_employee_tablets', { p_employee: to, p_devices: mine }); onClose() } catch (x) { setError(explain(x)) }
  }
  return <Modal title={e.id ? 'Edit employee' : 'Add employee'} onClose={onClose}><form className="space-y-4" onSubmit={save}>
    <Field label="Name"><input className="field" required value={f.name} onChange={x => set({ ...f, name: x.target.value })} /></Field><Field label="Employee ID" hint="Used to sign in on the handover page and on the tablet"><input className="field uppercase" required value={f.code} onChange={x => set({ ...f, code: x.target.value })} /></Field>
    <Field label={e.id ? 'New PIN (leave empty to keep)' : 'PIN'} hint="6 to 12 digits. Tell it only to this employee."><input className="field" inputMode="numeric" autoComplete="off" required={!e.id} pattern="[0-9]{6,12}" value={pin} onChange={x => setPin(x.target.value)} /></Field>
    <Field label="Phone"><input className="field" type="tel" value={f.phone} onChange={x => set({ ...f, phone: x.target.value })} /></Field><Field label="Department (optional)"><input className="field" value={f.department} onChange={x => set({ ...f, department: x.target.value })} /></Field>
    <Pick label="Tablets this person can use" find="Find a tablet" empty="Add tablets first, on the Tablets page." items={tablets.map(d => ({ id: d.id, name: d.name, more: d.staff.length ? `${people(d)}: ${d.staff.join(', ')}` : 'Nobody yet' }))} value={mine} onChange={setMine} />
    <Check label="Active" hint="Inactive employees cannot sign in" value={f.active} onChange={active => set({ ...f, active })} />{error && <p role="alert" className="text-bad">{error}</p>}
    <div className="flex gap-2">{e.id && <button type="button" className="btn btn-bad" onClick={() => setDel(true)}>Delete</button>}<button className="btn btn-main flex-1">Save</button></div></form>
    {del && <Confirm bad title={`Delete ${e.name}?`} text="They are removed from their tablets and their monthly record is lost. Entries already made stay. To keep the record, mark the employee inactive instead." action="Delete" onYes={async () => { if (await run(() => db.remove('employees', e.id!), 'Employee deleted')) onClose() }} onClose={() => setDel(false)} />}</Modal>
}
