// HospitalIncident.jsx: one incoming or arrived patient on the hospital board.
// Shows ETA, the latest vitals (red when critical), the trend chart, and the Handover button.
// The card flashes red for a few seconds when an urgent_clinical_alert arrives for it.
import { post } from '../api.js';
import Badge from './Badge.jsx';
import VitalsChart from './VitalsChart.jsx';
import { useLive } from '../LiveContext.jsx';
import { useToast } from '../Toast.jsx';

export default function HospitalIncident({ incident: i }) {
  const toast = useToast();
  const { vitals, alert, touched } = useLive();
  const readings = vitals[i.id] || [];
  const last = readings[readings.length - 1];
  const alerting = alert && alert.incidentId === i.id && Date.now() - alert.receivedAt < 15000;

  async function handover() {
    try { await post(`/api/incidents/${i.id}/handover`); toast('Handover confirmed: incident closed', 'ok'); }
    catch (err) { toast(err.message, 'error'); }
  }

  return (
    <div className={`border-b border-soft p-3 ${alerting ? 'flash-crit' : touched[i.id] ? 'flash' : ''}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <Badge value={i.severity} /> <b>{i.type}</b> <Badge value={i.status} />
        {i.isSimulated && <span className="text-[10px] font-bold bg-[#FACC15] text-[#111827] px-1 rounded-sm">SIM</span>}
        <span className="flex-1" />
        <span className="text-xs">Unit <b>{i.ambulance?.callSign}</b></span>
        {i.etaMinutes != null && <span className="text-xs">ETA <b className="num">{i.etaMinutes} min</b> · <b className="num">{i.distanceToHospitalKm} km</b></span>}
      </div>

      {last ? (
        <div className={`grid grid-cols-4 gap-2 mt-2 text-center ${last.isCritical ? 'text-crit' : ''}`}>
          <div><div className="label">BP</div><b className="num text-lg">{last.systolic}/{last.diastolic}</b></div>
          <div><div className="label">HR</div><b className="num text-lg">{last.heartRate}</b></div>
          <div><div className="label">SpO2</div><b className="num text-lg">{last.spo2}%</b></div>
          <div><div className="label">Reading</div><b className="num text-xs">{new Date(last.recordedAt).toLocaleTimeString()}</b></div>
        </div>
      ) : <div className="text-xs text-ink2 mt-2">No vitals received yet.</div>}

      {readings.length > 0 && <div className="mt-2"><VitalsChart readings={readings} /></div>}

      {i.status === 'ARRIVED_AT_ER' && (
        <button className="btn btn-primary mt-2" onClick={handover}>Confirm patient handover</button>
      )}
    </div>
  );
}
