// IncidentCard.jsx: one scannable incident in the dispatcher's triage queue.
// Shows severity, type, status, ambulance, hospital, live ETA/distance and quick actions.
import { useState } from 'react';
import Badge from './Badge.jsx';
import { post, fieldErrors } from '../api.js';
import { useToast } from '../Toast.jsx';

export default function IncidentCard({ incident: i, selected, flashing, onSelect, onDispatch }) {
  const toast = useToast();
  const [cancelling, setCancelling] = useState(false); // is the cancel-reason box open?
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  async function cancel() {
    setError('');
    try {
      await post(`/api/incidents/${i.id}/cancel`, { reason });
      toast('Incident cancelled', 'ok');
      setCancelling(false);
    } catch (err) {
      setError(fieldErrors(err).reason || err.message); // 422 -> "reason" error
    }
  }

  const canDispatch = i.status === 'OPEN';
  const canReassign = ['DISPATCHED', 'ON_SCENE'].includes(i.status);
  const canCancel = ['OPEN', 'DISPATCHED', 'ON_SCENE'].includes(i.status);

  return (
    <div onClick={onSelect}
      className={`border-b border-soft p-3 cursor-pointer ${selected ? 'bg-slate-100' : 'bg-white'} ${flashing ? 'flash' : ''}`}
      style={{ borderLeft: `4px solid ${i.severity === 'CRITICAL' ? '#B91C1C' : i.severity === 'URGENT' ? '#B45309' : '#CBD5E1'}` }}>
      <div className="flex items-center gap-2 flex-wrap">
        <Badge value={i.severity} />
        <span className="font-bold">{i.type}</span>
        <Badge value={i.status} />
        {i.isSimulated && <span className="text-[10px] font-bold bg-[#FACC15] text-[#111827] px-1 rounded-sm">SIM</span>}
      </div>
      <div className="text-ink2 text-xs mt-1">{i.locationLabel || 'No location label'}</div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-xs">
        <div><span className="text-ink2">Unit </span><b>{i.ambulance?.callSign || '—'}</b></div>
        <div><span className="text-ink2">Hospital </span><b>{i.hospital?.name || '—'}</b></div>
        <div><span className="text-ink2">ETA </span><b className="num">{i.etaMinutes != null ? `${i.etaMinutes} min` : '—'}</b></div>
        <div><span className="text-ink2">Distance </span><b className="num">{i.distanceToHospitalKm != null ? `${i.distanceToHospitalKm} km` : '—'}</b></div>
      </div>
      {i.divertOverridden && <div className="text-xs text-divert mt-1">DIVERT overridden: {i.overrideReason}</div>}

      <div className="flex gap-2 mt-2" onClick={(e) => e.stopPropagation()}>
        {canDispatch && <button className="btn btn-primary btn-sm" onClick={onDispatch}>Dispatch</button>}
        {canReassign && <button className="btn btn-sm" onClick={onDispatch}>Reassign</button>}
        {canCancel && <button className="btn btn-sm" onClick={() => setCancelling(!cancelling)}>Cancel</button>}
      </div>

      {cancelling && (
        <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
          <input className="input" placeholder="Reason for cancelling (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn btn-danger btn-sm" onClick={cancel}>Confirm</button>
        </div>
      )}
      {error && <div className="err">{error}</div>}
    </div>
  );
}
