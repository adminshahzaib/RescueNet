// DispatchPanel.jsx: choose an ambulance and a hospital for one incident, then dispatch (or reassign).
//  - Nearest AVAILABLE ambulances and hospitals come from the server, nearest first.
//  - If the hospital is on DIVERT the server answers 409; we then show a reason box and
//    send the request again with overrideDivert: true and overrideReason.
import { useEffect, useState } from 'react';
import { get, post, ApiError, fieldErrors } from '../api.js';
import Badge from './Badge.jsx';
import Field from './Field.jsx';
import { useToast } from '../Toast.jsx';

export default function DispatchPanel({ incident, onDone, onBack }) {
  const toast = useToast();
  const [ambulances, setAmbulances] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [ambulanceId, setAmbulanceId] = useState('');
  const [hospitalId, setHospitalId] = useState(incident.hospital?.id || '');
  const [needOverride, setNeedOverride] = useState(false); // true after a DIVERT 409
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const { lat, lng } = incident.location;

  async function loadLists() {
    const [a, h] = await Promise.all([
      get(`/api/ambulances/nearest?lat=${lat}&lng=${lng}&limit=6`),
      get(`/api/hospitals?lat=${lat}&lng=${lng}`),
    ]);
    setAmbulances(a.ambulances);
    setHospitals(h.hospitals);
    setAmbulanceId((cur) => cur || a.ambulances[0]?.id || '');
    setHospitalId((cur) => cur || h.hospitals.find((x) => x.acceptingPatients)?.id || h.hospitals[0]?.id || '');
  }
  useEffect(() => { loadLists().catch((e) => toast(e.message, 'error')); }, [incident.id]); // eslint-disable-line

  async function submit() {
    setErrors({});
    setBusy(true);
    try {
      const body = { ambulanceId, hospitalId };
      if (needOverride) { body.overrideDivert = true; body.overrideReason = reason; }
      await post(`/api/incidents/${incident.id}/dispatch`, body);
      toast('Dispatched', 'ok');
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && /DIVERT/i.test(err.message)) {
        setNeedOverride(true);                      // ask for a reason, then resend
        toast(err.message, 'error');
      } else if (err.status === 409) {
        toast(err.message, 'error');                // e.g. ambulance just taken: refresh the lists
        setAmbulanceId('');
        loadLists().catch(() => {});
      } else {
        const f = fieldErrors(err);
        setErrors(f);
        if (!Object.keys(f).length) toast(err.message, 'error');
      }
    } finally { setBusy(false); }
  }

  return (
    <div className="p-3">
      <div className="mb-3">
        <b>{incident.type}</b> <Badge value={incident.severity} /> <Badge value={incident.status} />
        <div className="text-ink2 text-xs">{incident.locationLabel || `${lat.toFixed(4)}, ${lng.toFixed(4)}`}</div>
      </div>

      <div className="label">1. Ambulance (nearest available first)</div>
      <div className="card mb-3">
        {ambulances.length === 0 && <div className="p-3 text-ink2">No ambulance is AVAILABLE right now.</div>}
        {ambulances.map((a) => (
          <label key={a.id} className="flex items-center gap-3 px-3 py-2 border-b border-soft last:border-0 cursor-pointer">
            <input type="radio" name="amb" checked={ambulanceId === a.id} onChange={() => setAmbulanceId(a.id)} />
            <b className="w-16">{a.callSign}</b>
            <Badge value={a.status} />
            <span className="flex-1" />
            <span className="num text-xs">{a.distanceKm} km · {a.etaMinutes} min</span>
          </label>
        ))}
      </div>
      {errors.ambulanceId && <div className="err mb-2">{errors.ambulanceId}</div>}

      <div className="label">2. Receiving hospital (nearest first)</div>
      <div className="card mb-3">
        {hospitals.map((h) => (
          <label key={h.id} className="flex items-center gap-3 px-3 py-2 border-b border-soft last:border-0 cursor-pointer">
            <input type="radio" name="hosp" checked={hospitalId === h.id} onChange={() => setHospitalId(h.id)} />
            <div className="flex-1">
              <b>{h.name}</b> <Badge value={h.status} />
              <div className="text-xs text-ink2 num">
                Trauma bays {h.availableTraumaBays}/{h.totalTraumaBays} · ICU {h.availableIcuBeds}/{h.totalIcuBeds}
              </div>
            </div>
            <span className="num text-xs">{h.distanceKm} km · {h.etaMinutes} min</span>
          </label>
        ))}
      </div>
      {errors.hospitalId && <div className="err mb-2">{errors.hospitalId}</div>}

      {needOverride && (
        <div className="border border-divert bg-violet-50 rounded p-3 mb-3">
          <div className="font-bold text-divert mb-1">Hospital is on DIVERT</div>
          <Field label="Reason for sending the patient anyway (required, recorded in the audit log)" error={errors.overrideReason}>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      )}

      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy || !ambulanceId || !hospitalId} onClick={submit}>
          {needOverride ? 'Dispatch with override' : incident.status === 'OPEN' ? 'Dispatch' : 'Reassign'}
        </button>
        <button className="btn" onClick={onBack}>Back to queue</button>
      </div>
    </div>
  );
}
