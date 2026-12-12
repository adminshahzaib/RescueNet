// NewIncidentForm.jsx: create an incident. The location comes from clicking the map
// (the Dispatcher page passes the clicked point in "picked") or from typing lat/lng.
import { useEffect, useState } from 'react';
import { post, fieldErrors } from '../api.js';
import Field from './Field.jsx';
import { useToast } from '../Toast.jsx';

const TYPES = ['Highway Trauma', 'Road Accident', 'Cardiac Arrest', 'Stroke', 'Fall / Injury', 'Burns', 'Respiratory Distress'];

export default function NewIncidentForm({ picked, onPickText, onCreated, onBack }) {
  const toast = useToast();
  const [type, setType] = useState(TYPES[0]);
  const [severity, setSeverity] = useState('URGENT');
  const [description, setDescription] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  // When the dispatcher clicks the map, copy the point into the inputs.
  useEffect(() => {
    if (picked) { setLat(picked.lat.toFixed(5)); setLng(picked.lng.toFixed(5)); }
  }, [picked]);

  // Typing coordinates also moves the pin on the map.
  function typed(newLat, newLng) {
    setLat(newLat); setLng(newLng);
    if (newLat !== '' && newLng !== '' && !Number.isNaN(+newLat) && !Number.isNaN(+newLng)) onPickText(+newLat, +newLng);
  }

  async function submit(e) {
    e.preventDefault();
    setErrors({});
    setBusy(true);
    try {
      const body = { type, severity, location: { lat: Number(lat), lng: Number(lng) } };
      if (description) body.description = description;
      if (locationLabel) body.locationLabel = locationLabel;
      const data = await post('/api/incidents', body);
      toast('Incident created: choose an ambulance and hospital', 'ok');
      onCreated(data.incident);
    } catch (err) {
      const f = fieldErrors(err);
      setErrors(f);
      if (!Object.keys(f).length) toast(err.message, 'error');
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="p-3">
      <p className="text-ink2 mb-3">Click the map to set the scene location, or type the coordinates.</p>
      <Field label="Incident type" error={errors.type}>
        <input className="input" list="types" value={type} onChange={(e) => setType(e.target.value)} />
        <datalist id="types">{TYPES.map((t) => <option key={t} value={t} />)}</datalist>
      </Field>
      <Field label="Severity" error={errors.severity}>
        <select className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="CRITICAL">CRITICAL</option>
          <option value="URGENT">URGENT</option>
          <option value="STANDARD">STANDARD</option>
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Latitude" error={errors['location.lat'] || errors.location}>
          <input className="input num" value={lat} onChange={(e) => typed(e.target.value, lng)} />
        </Field>
        <Field label="Longitude" error={errors['location.lng']}>
          <input className="input num" value={lng} onChange={(e) => typed(lat, e.target.value)} />
        </Field>
      </div>
      <Field label="Location label (landmark, road)" error={errors.locationLabel}>
        <input className="input" value={locationLabel} onChange={(e) => setLocationLabel(e.target.value)} />
      </Field>
      <Field label="Notes" error={errors.description}>
        <textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy}>Create incident</button>
        <button type="button" className="btn" onClick={onBack}>Back to queue</button>
      </div>
    </form>
  );
}
