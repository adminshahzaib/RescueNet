// FleetPanel.jsx: manage ambulances and hospitals (create, activate / deactivate).
// Inactive units disappear from dispatcher lists but stay here, so history is never lost.
import { useEffect, useState } from 'react';
import { get, post, patch, fieldErrors } from '../../api.js';
import Avatar from '../Avatar.jsx';
import Badge from '../Badge.jsx';
import Drawer from '../Drawer.jsx';
import Field from '../Field.jsx';
import { useToast } from '../../Toast.jsx';

export default function FleetPanel() {
  const toast = useToast();
  const [ambulances, setAmbulances] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [drawer, setDrawer] = useState(null); // 'ambulance' | 'hospital' | null

  async function load() {
    try {
      setAmbulances((await get('/api/admin/ambulances')).ambulances);
      setHospitals((await get('/api/admin/hospitals')).hospitals);
    } catch (e) { toast(e.message, 'error'); }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line

  async function toggle(kind, item) {
    try { await patch(`/api/admin/${kind}/${item.id}`, { isActive: !item.isActive }); load(); }
    catch (e) { toast(e.message, 'error'); }
  }

  return (
    <div className="grid lg:grid-cols-2 gap-3 items-start">
      <div className="card">
        <div className="card-h"><span>Ambulances ({ambulances.length})</span>
          <button className="btn btn-primary btn-sm" onClick={() => setDrawer('ambulance')}>+ New ambulance</button></div>
        <table className="w-full">
          <thead><tr><th className="th">Unit</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody>
            {ambulances.map((a) => (
              <tr key={a.id} className={a.isActive ? '' : 'opacity-60'}>
                <td className="td"><div className="flex items-center gap-2"><Avatar name={a.callSign} size={32} /><b>{a.callSign}</b></div></td>
                <td className="td">{a.isActive ? <Badge value={a.status} /> : <Badge value="CANCELLED">INACTIVE</Badge>}</td>
                <td className="td text-right"><button className="btn btn-sm" onClick={() => toggle('ambulances', a)}>{a.isActive ? 'Deactivate' : 'Activate'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="card-h"><span>Hospitals ({hospitals.length})</span>
          <button className="btn btn-primary btn-sm" onClick={() => setDrawer('hospital')}>+ New hospital</button></div>
        <table className="w-full">
          <thead><tr><th className="th">Hospital</th><th className="th">Capacity (trauma / ICU / vent.)</th><th className="th" /></tr></thead>
          <tbody>
            {hospitals.map((h) => (
              <tr key={h.id} className={h.isActive ? '' : 'opacity-60'}>
                <td className="td"><div className="flex items-center gap-2"><Avatar name={h.name} size={32} /><b>{h.name}</b></div></td>
                <td className="td num text-xs">{h.totalTraumaBays} / {h.totalIcuBeds} / {h.totalVentilators}</td>
                <td className="td text-right"><button className="btn btn-sm" onClick={() => toggle('hospitals', h)}>{h.isActive ? 'Deactivate' : 'Activate'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {drawer === 'ambulance' && <NewAmbulance onClose={() => setDrawer(null)} onSaved={() => { setDrawer(null); load(); }} />}
      {drawer === 'hospital' && <NewHospital onClose={() => setDrawer(null)} onSaved={() => { setDrawer(null); load(); }} />}
    </div>
  );
}

// Both "new" forms work the same way, so they share one small helper.
function useCreateForm(initial, path, numberFields, onSaved) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    setErrors({});
    const body = { ...f };
    numberFields.forEach((k) => { body[k] = body[k] === '' ? undefined : Number(body[k]); }); // text -> number
    if (body.address === '') delete body.address;
    try { await post(path, body); toast('Saved', 'ok'); onSaved(); }
    catch (err) {
      const found = fieldErrors(err);
      setErrors(found);
      if (!Object.keys(found).length) toast(err.message, 'error'); // 409 duplicate name / call sign
    }
  }
  return { f, set, errors, submit };
}

function NewAmbulance({ onClose, onSaved }) {
  const { f, set, errors, submit } = useCreateForm({ callSign: '', lat: '', lng: '' }, '/api/admin/ambulances', ['lat', 'lng'], onSaved);
  return (
    <Drawer title="New ambulance" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Call sign (letters, digits, - _)" error={errors.callSign}><input className="input" value={f.callSign} onChange={set('callSign')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Base latitude" error={errors.lat}><input className="input num" value={f.lat} onChange={set('lat')} /></Field>
          <Field label="Base longitude" error={errors.lng}><input className="input num" value={f.lng} onChange={set('lng')} /></Field>
        </div>
        <button className="btn btn-primary">Create ambulance</button>
      </form>
    </Drawer>
  );
}

function NewHospital({ onClose, onSaved }) {
  const { f, set, errors, submit } = useCreateForm(
    { name: '', address: '', lat: '', lng: '', totalTraumaBays: '', totalIcuBeds: '', totalVentilators: '' },
    '/api/admin/hospitals', ['lat', 'lng', 'totalTraumaBays', 'totalIcuBeds', 'totalVentilators'], onSaved);
  return (
    <Drawer title="New hospital" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Name" error={errors.name}><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Address" error={errors.address}><input className="input" value={f.address} onChange={set('address')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Latitude" error={errors.lat}><input className="input num" value={f.lat} onChange={set('lat')} /></Field>
          <Field label="Longitude" error={errors.lng}><input className="input num" value={f.lng} onChange={set('lng')} /></Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Trauma bays" error={errors.totalTraumaBays}><input className="input num" value={f.totalTraumaBays} onChange={set('totalTraumaBays')} /></Field>
          <Field label="ICU beds" error={errors.totalIcuBeds}><input className="input num" value={f.totalIcuBeds} onChange={set('totalIcuBeds')} /></Field>
          <Field label="Ventilators" error={errors.totalVentilators}><input className="input num" value={f.totalVentilators} onChange={set('totalVentilators')} /></Field>
        </div>
        <button className="btn btn-primary">Create hospital</button>
      </form>
    </Drawer>
  );
}
