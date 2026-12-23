import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { db, explain, type Device, type Employee } from '../api'
import { Check, Confirm, Field, Head, Loaded, Modal, Tag, run, useList, useMe } from '../ui'

export default function Employees() {
  const q = useList<Employee>('employees', { order: 'name' }), devices = useList<Device>('device_overview', {}, 60000), { canManage } = useMe(), [find, setFind] = useState(''), [edit, setEdit] = useState<Partial<Employee> | null>(null)
  const rows = q.data && q.data.filter(e => `${e.name} ${e.code} ${e.department ?? ''}`.toLowerCase().includes(find.toLowerCase()))
  return <><Head title="Employees">{canManage && <button className="btn btn-main" onClick={() => setEdit({ active: true })}><Plus size={18} />Add employee</button>}</Head>
    <div className="card"><div className="border-b border-line p-3"><input className="field max-w-xs" aria-label="Search employees" placeholder="Name, code or department" value={find} onChange={e => setFind(e.target.value)} /></div><div className="overflow-x-auto"><Loaded q={{ ...q, data: rows }} empty={q.data?.length ? 'No employee matches this search.' : 'No employees yet.'}>{es => <table className="tbl"><thead><tr><th>Name</th><th>Code</th><th>Department</th><th>Tablets</th><th></th></tr></thead><tbody>{es.map(e => <tr key={e.id}>
      <td className="font-medium">{e.name} {!e.active && <Tag tone="off">Inactive</Tag>}</td><td>{e.code}</td><td>{e.department ?? '-'}</td><td>{devices.data?.filter(d => d.employee_id === e.id).map(d => <Link key={d.id} className="mr-2 text-brand hover:underline" to={'/devices/' + d.id}>{d.name}</Link>)}</td><td className="text-right">{canManage && <button className="btn" onClick={() => setEdit(e)}>Edit</button>}</td></tr>)}</tbody></table>}</Loaded></div></div>
    {edit && <Editor e={edit} onClose={() => { setEdit(null); q.reload() }} />}</>
}
function Editor({ e, onClose }: { e: Partial<Employee>; onClose: () => void }) {
  const [f, set] = useState({ name: e.name ?? '', code: e.code ?? '', phone: e.phone ?? '', department: e.department ?? '', active: e.active ?? true }), [pin, setPin] = useState(''), [error, setError] = useState(''), [id, setId] = useState(e.id), [del, setDel] = useState(false)
  const save = async (ev: FormEvent) => {
    ev.preventDefault(); setError('')
    const row = { ...f, name: f.name.trim(), code: f.code.trim().toUpperCase(), phone: f.phone.trim() || null, department: f.department.trim() || null }
    try { let to = id; if (to) await db.update('employees', [to], row); else { to = await db.insert('employees', row); setId(to) } if (pin) await db.rpc('set_employee_pin', { p_employee: to, p_pin: pin }); onClose() } catch (x) { setError(explain(x)) }
  }
  return <Modal title={e.id ? 'Edit employee' : 'Add employee'} onClose={onClose}><form className="space-y-4" onSubmit={save}>
    <Field label="Name"><input className="field" required value={f.name} onChange={x => set({ ...f, name: x.target.value })} /></Field><Field label="Employee code" hint="Used to sign in on the tablet"><input className="field uppercase" required value={f.code} onChange={x => set({ ...f, code: x.target.value })} /></Field>
    <Field label={e.id ? 'New PIN (leave empty to keep)' : 'PIN'} hint="6 to 12 digits"><input className="field" inputMode="numeric" autoComplete="off" required={!e.id} pattern="[0-9]{6,12}" value={pin} onChange={x => setPin(x.target.value)} /></Field>
    <Field label="Department (optional)"><input className="field" value={f.department} onChange={x => set({ ...f, department: x.target.value })} /></Field><Field label="Phone (optional)"><input className="field" type="tel" value={f.phone} onChange={x => set({ ...f, phone: x.target.value })} /></Field>
    <Check label="Active" hint="Inactive employees cannot sign in" value={f.active} onChange={active => set({ ...f, active })} />{error && <p role="alert" className="text-bad">{error}</p>}
    <div className="flex gap-2">{e.id && <button type="button" className="btn btn-bad" onClick={() => setDel(true)}>Delete</button>}<button className="btn btn-main flex-1">Save</button></div></form>
    {del && <Confirm bad title={`Delete ${e.name}?`} text="Their tablets become unassigned. To keep the record, mark the employee inactive instead." action="Delete" onYes={async () => { if (await run(() => db.remove('employees', e.id!), 'Employee deleted')) onClose() }} onClose={() => setDel(false)} />}</Modal>
}
