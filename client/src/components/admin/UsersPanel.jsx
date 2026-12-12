// UsersPanel.jsx: list, create, activate / deactivate and reset password for users.
// Hospital staff must be bound to a hospital, paramedics to an ambulance (the form shows the right picker).
import { useEffect, useState } from 'react';
import { get, post, patch, fieldErrors } from '../../api.js';
import Avatar from '../Avatar.jsx';
import Badge from '../Badge.jsx';
import Drawer from '../Drawer.jsx';
import Field from '../Field.jsx';
import { useToast } from '../../Toast.jsx';

const ROLES = ['EMERGENCY_DISPATCHER', 'AMBULANCE_PARAMEDIC', 'HOSPITAL_STAFF', 'SYSTEM_ADMIN'];

export default function UsersPanel() {
  const toast = useToast();
  const [data, setData] = useState({ items: [], total: 0 });
  const [hospitals, setHospitals] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [drawer, setDrawer] = useState(null); // null | 'create' | { reset: user }
  const LIMIT = 15;

  async function load() {
    const params = new URLSearchParams({ page, limit: LIMIT });
    if (q) params.set('q', q);
    if (role) params.set('role', role);
    try { setData(await get(`/api/admin/users?${params}`)); } catch (e) { toast(e.message, 'error'); }
  }
  useEffect(() => { load(); }, [q, role, page]); // eslint-disable-line
  useEffect(() => {
    get('/api/admin/hospitals').then((d) => setHospitals(d.hospitals));
    get('/api/admin/ambulances').then((d) => setAmbulances(d.ambulances));
  }, []);

  const facility = (u) =>
    hospitals.find((h) => h.id === u.hospitalId)?.name || ambulances.find((a) => a.id === u.ambulanceId)?.callSign || '—';

  async function toggleActive(u) {
    try { await patch(`/api/admin/users/${u.id}`, { isActive: !u.isActive }); load(); }
    catch (e) { toast(e.message, 'error'); } // e.g. "cannot deactivate yourself" (409)
  }

  return (
    <div className="card">
      <div className="card-h">
        <span>Users ({data.total})</span>
        <button className="btn btn-primary btn-sm" onClick={() => setDrawer('create')}>+ New user</button>
      </div>
      <div className="p-3 flex gap-2 flex-wrap border-b border-soft">
        <input className="input w-64" placeholder="Search name or e-mail" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="input w-56" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr><th className="th">User</th><th className="th">Role</th><th className="th">Facility</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody>
            {data.items.map((u) => (
              <tr key={u.id} className={u.isActive ? '' : 'opacity-60'}>
                <td className="td"><div className="flex items-center gap-2"><Avatar name={u.name} size={32} />
                  <div><div className="font-semibold">{u.name}</div><div className="text-xs text-ink2">{u.email}</div></div></div></td>
                <td className="td"><Badge value={u.role} /></td>
                <td className="td">{facility(u)}</td>
                <td className="td">{u.isActive ? <Badge value="AVAILABLE">ACTIVE</Badge> : <Badge value="CANCELLED">DEACTIVATED</Badge>}</td>
                <td className="td text-right whitespace-nowrap">
                  <button className="btn btn-sm mr-2" onClick={() => toggleActive(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
                  <button className="btn btn-sm" onClick={() => setDrawer({ reset: u })}>Reset password</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="p-3 flex items-center gap-2 text-xs">
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="num">Page {page} of {Math.max(1, Math.ceil(data.total / LIMIT))}</span>
        <button className="btn btn-sm" disabled={page * LIMIT >= data.total} onClick={() => setPage(page + 1)}>Next</button>
      </div>

      {drawer === 'create' && <CreateUser hospitals={hospitals} ambulances={ambulances} onClose={() => setDrawer(null)} onSaved={() => { setDrawer(null); load(); }} />}
      {drawer?.reset && <ResetPassword user={drawer.reset} onClose={() => setDrawer(null)} />}
    </div>
  );
}

function CreateUser({ hospitals, ambulances, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'HOSPITAL_STAFF', hospitalId: '', ambulanceId: '' });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setErrors({});
    const body = { name: f.name, email: f.email, password: f.password, role: f.role };
    if (f.role === 'HOSPITAL_STAFF') body.hospitalId = f.hospitalId;   // binding depends on role
    if (f.role === 'AMBULANCE_PARAMEDIC') body.ambulanceId = f.ambulanceId;
    try { await post('/api/admin/users', body); toast('User created', 'ok'); onSaved(); }
    catch (err) {
      const found = fieldErrors(err);
      setErrors(found);
      if (!Object.keys(found).length) toast(err.message, 'error'); // 409 duplicate e-mail
    }
  }

  return (
    <Drawer title="New user" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Full name" error={errors.name}><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="E-mail" error={errors.email}><input className="input" value={f.email} onChange={set('email')} /></Field>
        <Field label="Password (10+ characters, a letter and a digit)" error={errors.password}><input className="input" type="password" value={f.password} onChange={set('password')} /></Field>
        <Field label="Role" error={errors.role}>
          <select className="input" value={f.role} onChange={set('role')}>{ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}</select>
        </Field>
        {f.role === 'HOSPITAL_STAFF' && (
          <Field label="Hospital" error={errors.hospitalId}>
            <select className="input" value={f.hospitalId} onChange={set('hospitalId')}>
              <option value="">Select hospital…</option>{hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </Field>
        )}
        {f.role === 'AMBULANCE_PARAMEDIC' && (
          <Field label="Ambulance" error={errors.ambulanceId}>
            <select className="input" value={f.ambulanceId} onChange={set('ambulanceId')}>
              <option value="">Select ambulance…</option>{ambulances.map((a) => <option key={a.id} value={a.id}>{a.callSign}</option>)}
            </select>
          </Field>
        )}
        <button className="btn btn-primary">Create user</button>
      </form>
    </Drawer>
  );
}

function ResetPassword({ user, onClose }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  async function submit(e) {
    e.preventDefault();
    try {
      await post(`/api/admin/users/${user.id}/reset-password`, { password });
      toast('Password reset. The user is signed out immediately.', 'ok');
      onClose();
    } catch (err) { setErrors(fieldErrors(err)); if (!err.details) toast(err.message, 'error'); }
  }
  return (
    <Drawer title={`Reset password: ${user.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="New password" error={errors.password}><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button className="btn btn-primary">Reset password</button>
      </form>
    </Drawer>
  );
}
