// Paramedic.jsx: the field screen for ONE ambulance and its active incident.
// Big buttons (min 48px). The screen only offers the NEXT legal step, so a wrong tap is impossible.
//  - sends the phone's GPS position to the server every 4 seconds while on a mission
//  - vitals form (critical readings make the server alert the hospital and hold blood)
//  - big red Critical Deterioration button
import { useEffect, useState } from 'react';
import { useLive } from '../LiveContext.jsx';
import { patch, post, fieldErrors } from '../api.js';
import Badge from '../components/Badge.jsx';
import Field from '../components/Field.jsx';
import VitalsChart from '../components/VitalsChart.jsx';
import { useToast } from '../Toast.jsx';

const STEPS = ['DISPATCHED', 'ON_SCENE', 'TRANSPORTING', 'ARRIVED_AT_ER'];
const NEXT = { DISPATCHED: 'ON_SCENE', ON_SCENE: 'TRANSPORTING', TRANSPORTING: 'ARRIVED_AT_ER' };
const NEXT_LABEL = { ON_SCENE: 'ARRIVED ON SCENE', TRANSPORTING: 'PATIENT LOADED: TRANSPORTING', ARRIVED_AT_ER: 'ARRIVED AT HOSPITAL' };
const BLOOD_GROUPS = ['UNKNOWN', 'A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG'];

export default function Paramedic() {
  const toast = useToast();
  const { ambulances, incidents, hospitals, vitals, addVital, loadSnapshot } = useLive();
  const ambulance = ambulances[0];                 // the paramedic only receives their own ambulance
  const incident = incidents[0];                   // ...and their own active incident
  const hospital = hospitals[0];
  const readings = (incident && vitals[incident.id]) || [];

  const onMission = incident && ['DISPATCHED', 'ON_SCENE', 'TRANSPORTING'].includes(incident.status);
  const patientAvailable = incident && ['ON_SCENE', 'TRANSPORTING', 'ARRIVED_AT_ER'].includes(incident.status);

  // ---------- GPS ping every 4 seconds ----------
  const [gps, setGps] = useState({ state: 'idle', at: null, text: '' });
  const [manual, setManual] = useState({ lat: '', lng: '' });

  async function sendPing(lat, lng) {
    await patch(`/api/ambulances/${ambulance.id}/location`, { lat, lng });
    setGps({ state: 'ok', at: new Date(), text: '' });
  }

  useEffect(() => {
    if (!onMission || !ambulance) return undefined;
    const ping = () => {
      if (!navigator.geolocation) { setGps({ state: 'error', at: null, text: 'No GPS in this browser' }); return; }
      navigator.geolocation.getCurrentPosition(
        (pos) => sendPing(pos.coords.latitude, pos.coords.longitude).catch((e) => setGps({ state: 'error', at: null, text: e.message })),
        (err) => setGps({ state: 'error', at: null, text: err.message }),
        { enableHighAccuracy: true, timeout: 3000 },
      );
    };
    ping();
    const id = setInterval(ping, 4000);
    return () => clearInterval(id);
  }, [onMission, ambulance?.id]); // eslint-disable-line

  // The server does not push our own GPS-based ETA to us, so re-load the snapshot every 8 seconds.
  useEffect(() => {
    if (!onMission) return undefined;
    const id = setInterval(() => loadSnapshot().catch(() => {}), 8000);
    return () => clearInterval(id);
  }, [onMission]); // eslint-disable-line

  // ---------- next status step ----------
  const [stepBusy, setStepBusy] = useState(false);
  async function nextStep() {
    setStepBusy(true);
    try { await post(`/api/incidents/${incident.id}/transition`, { status: NEXT[incident.status] }); }
    catch (e) { toast(e.message, 'error'); }
    finally { setStepBusy(false); }
  }

  // ---------- vitals form ----------
  const [form, setForm] = useState({ systolic: '', diastolic: '', heartRate: '', spo2: '', bloodGroup: 'UNKNOWN' });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function sendVitals(e) {
    e.preventDefault();
    const found = {};
    if (!(+form.systolic > +form.diastolic)) found.diastolic = 'Diastolic must be lower than systolic';
    if (form.spo2 === '' || +form.spo2 < 0 || +form.spo2 > 100) found.spo2 = 'SpO2 must be 0 to 100';
    if (form.heartRate === '') found.heartRate = 'Required';
    if (form.systolic === '') found.systolic = 'Required';
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      const data = await post(`/api/incidents/${incident.id}/vitals`, {
        systolic: +form.systolic, diastolic: +form.diastolic, heartRate: +form.heartRate, spo2: +form.spo2,
        bloodGroup: form.bloodGroup,
      });
      addVital(incident.id, data.vital); // the server does not echo our own reading back over the socket
      if (data.critical) toast(`CRITICAL reading: hospital alerted, ${data.alert.hold?.reserved || 0} units of blood held`, 'error');
      else toast('Vitals sent', 'ok');
    } catch (err) {
      const f = fieldErrors(err);
      setErrors(f);
      if (!Object.keys(f).length) toast(err.message, 'error');
    }
  }

  async function criticalAlert() {
    if (!window.confirm('Send CRITICAL DETERIORATION alert to the hospital?')) return;
    try {
      const data = await post(`/api/incidents/${incident.id}/critical-alert`);
      toast(`Alert sent. ${data.alert.hold?.reserved || 0} units of blood on hold.`, 'error');
    } catch (err) { toast(err.message, 'error'); }
  }

  // ---------- no mission ----------
  if (!incident) {
    return (
      <div className="max-w-xl mx-auto card p-6 text-center">
        <div className="text-lg font-bold mb-2">{ambulance?.callSign || 'Ambulance'} standing by</div>
        <Badge value={ambulance?.status || 'AVAILABLE'} />
        <p className="text-ink2 mt-3">No active mission. You will be notified when dispatch assigns an incident.</p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto flex flex-col gap-3">
      {/* mission header */}
      <div className="card">
        <div className="p-3 border-b border-soft">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge value={incident.severity} /> <b className="text-base">{incident.type}</b>
          </div>
          <div className="text-ink2 text-xs mt-1">{incident.locationLabel || ''}</div>
        </div>
        <div className="flex">
          {STEPS.map((s) => {
            const done = STEPS.indexOf(s) < STEPS.indexOf(incident.status);
            const now = s === incident.status;
            return (
              <div key={s} className={`flex-1 text-center text-[10px] font-bold py-2 border-r border-soft last:border-0
                ${now ? 'bg-ink text-white' : done ? 'bg-slate-200 text-ink2' : 'text-ink2'}`}>
                {s.replace(/_/g, ' ')}
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-3 text-center p-3 gap-2">
          <div><div className="label">Destination</div><b>{hospital?.name || incident.hospital?.name || '—'}</b></div>
          <div><div className="label">ETA</div><b className="num text-lg">{incident.etaMinutes != null ? `${incident.etaMinutes} min` : '—'}</b></div>
          <div><div className="label">Distance</div><b className="num text-lg">{incident.distanceToHospitalKm != null ? `${incident.distanceToHospitalKm} km` : '—'}</b></div>
        </div>
        <div className="px-3 pb-3 text-xs flex items-center gap-2">
          <span className={`inline-block w-2.5 h-2.5 rounded-full ${gps.state === 'ok' ? 'bg-green-600' : gps.state === 'error' ? 'bg-crit' : 'bg-slate-400'}`} />
          {gps.state === 'ok' && <span>GPS ping sent <span className="num">{gps.at.toLocaleTimeString()}</span> (every 4 s)</span>}
          {gps.state === 'error' && <span className="text-crit">GPS unavailable: {gps.text}</span>}
          {gps.state === 'idle' && <span className="text-ink2">GPS idle</span>}
        </div>
        {gps.state === 'error' && onMission && (
          <div className="px-3 pb-3 flex gap-2">
            <input className="input num" placeholder="lat" value={manual.lat} onChange={(e) => setManual({ ...manual, lat: e.target.value })} />
            <input className="input num" placeholder="lng" value={manual.lng} onChange={(e) => setManual({ ...manual, lng: e.target.value })} />
            <button className="btn" onClick={() => sendPing(+manual.lat, +manual.lng).catch((e) => toast(e.message, 'error'))}>Send position</button>
          </div>
        )}
      </div>

      {/* only the single next legal step */}
      {NEXT[incident.status] && (
        <button className="btn btn-primary btn-lg" disabled={stepBusy} onClick={nextStep}>{NEXT_LABEL[NEXT[incident.status]]}</button>
      )}
      {incident.status === 'ARRIVED_AT_ER' && (
        <div className="card p-3 text-center font-semibold">Waiting for the hospital team to confirm handover.</div>
      )}

      {/* critical alert */}
      {patientAvailable && (
        <button className="btn btn-danger btn-lg text-lg font-bold" onClick={criticalAlert}>CRITICAL DETERIORATION</button>
      )}

      {/* vitals */}
      {patientAvailable && (
        <form onSubmit={sendVitals} className="card p-3" noValidate>
          <div className="card-h -mx-3 -mt-3 mb-3">Patient vitals</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Systolic (mmHg)" error={errors.systolic}><input className="input num h-12" inputMode="numeric" value={form.systolic} onChange={set('systolic')} /></Field>
            <Field label="Diastolic (mmHg)" error={errors.diastolic}><input className="input num h-12" inputMode="numeric" value={form.diastolic} onChange={set('diastolic')} /></Field>
            <Field label="Heart rate (bpm)" error={errors.heartRate}><input className="input num h-12" inputMode="numeric" value={form.heartRate} onChange={set('heartRate')} /></Field>
            <Field label="SpO2 (%)" error={errors.spo2}><input className="input num h-12" inputMode="numeric" value={form.spo2} onChange={set('spo2')} /></Field>
          </div>
          <Field label="Blood group (if known)" error={errors.bloodGroup}>
            <select className="input h-12" value={form.bloodGroup} onChange={set('bloodGroup')}>
              {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g.replace('_', ' ')}</option>)}
            </select>
          </Field>
          <button className="btn btn-primary btn-lg">Send vitals</button>

          <div className="mt-4"><VitalsChart readings={readings} /></div>
          {readings.length > 0 && (
            <table className="w-full mt-2 text-xs">
              <thead><tr><th className="th">Time</th><th className="th">BP</th><th className="th">HR</th><th className="th">SpO2</th></tr></thead>
              <tbody>
                {[...readings].reverse().slice(0, 5).map((r) => (
                  <tr key={r.id} className={r.isCritical ? 'bg-red-50 text-crit font-bold' : ''}>
                    <td className="td num">{new Date(r.recordedAt).toLocaleTimeString()}</td>
                    <td className="td num">{r.systolic}/{r.diastolic}</td>
                    <td className="td num">{r.heartRate}</td>
                    <td className="td num">{r.spo2}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </form>
      )}
    </div>
  );
}
