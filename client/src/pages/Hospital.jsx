// Hospital.jsx: console for the staff member's OWN hospital.
//   top    : capacity cards (trauma bays, ICU beds, ventilators) with - / + steppers + status control
//   left   : incoming / arrived patients with vitals and handover
//   right  : blood bank and holds
import { useLive } from '../LiveContext.jsx';
import { patch } from '../api.js';
import Badge from '../components/Badge.jsx';
import BloodBank from '../components/BloodBank.jsx';
import HospitalIncident from '../components/HospitalIncident.jsx';
import { useToast } from '../Toast.jsx';

// One resource card. "field" is the name the API expects (availableTraumaBays, ...).
function Capacity({ label, field, available, total, hospitalId, flashing }) {
  const toast = useToast();
  async function change(delta) {
    try { await patch(`/api/hospitals/${hospitalId}/capacity`, { [field]: available + delta }); }
    catch (err) { toast(err.message, 'error'); }
  }
  return (
    <div className={`card p-3 ${flashing ? 'flash' : ''}`}>
      <div className="label">{label}</div>
      <div className="flex items-center justify-between">
        <button className="btn" disabled={available <= 0} onClick={() => change(-1)}>−</button>
        <div className="text-center">
          <span className="num text-3xl font-bold">{available}</span>
          <span className="num text-ink2"> / {total}</span>
        </div>
        <button className="btn" disabled={available >= total} onClick={() => change(1)}>+</button>
      </div>
    </div>
  );
}

export default function Hospital() {
  const toast = useToast();
  const { hospitals, incidents, touched } = useLive();
  const h = hospitals[0]; // staff only ever receive their own hospital
  if (!h) return <div className="p-4 text-ink2">Loading hospital…</div>;

  async function setOverride(e) {
    const v = e.target.value;
    try { await patch(`/api/hospitals/${h.id}/status-override`, { override: v === 'AUTO' ? null : v }); }
    catch (err) { toast(err.message, 'error'); }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <h1 className="text-lg font-bold">{h.name}</h1>
        <Badge value={h.status} />
        <span className="text-xs text-ink2">
          automatic: <b>{h.autoStatus}</b> · override: <b>{h.statusOverride || 'none'}</b>
        </span>
        <span className="flex-1" />
        <label className="text-xs font-semibold text-ink2">Status override</label>
        <select className="input w-44" value={h.statusOverride || 'AUTO'} onChange={setOverride}>
          <option value="AUTO">Automatic (clear)</option>
          <option value="NORMAL">NORMAL</option>
          <option value="BUSY">BUSY</option>
          <option value="DIVERT">DIVERT</option>
        </select>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <Capacity label="Trauma bays" field="availableTraumaBays" available={h.availableTraumaBays} total={h.totalTraumaBays} hospitalId={h.id} flashing={touched[h.id]} />
        <Capacity label="ICU beds" field="availableIcuBeds" available={h.availableIcuBeds} total={h.totalIcuBeds} hospitalId={h.id} flashing={touched[h.id]} />
        <Capacity label="Ventilators" field="availableVentilators" available={h.availableVentilators} total={h.totalVentilators} hospitalId={h.id} flashing={touched[h.id]} />
      </div>

      <div className="grid lg:grid-cols-2 gap-3 items-start">
        <div className="card">
          <div className="card-h">Incoming and arrived patients ({incidents.length})</div>
          {incidents.length === 0 && <div className="p-4 text-ink2">No patients en route to this emergency department.</div>}
          {incidents.map((i) => <HospitalIncident key={i.id} incident={i} />)}
        </div>
        <BloodBank hospitalId={h.id} />
      </div>
    </div>
  );
}
