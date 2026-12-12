// BloodBank.jsx: the hospital's blood stock (8 groups) and the active holds.
// A hold appears automatically when an ambulance reports critical vitals.
// PENDING holds show a live 30-minute countdown and Confirm / Release buttons.
import { post } from '../api.js';
import Badge from './Badge.jsx';
import Countdown from './Countdown.jsx';
import { useLive } from '../LiveContext.jsx';
import { useToast } from '../Toast.jsx';

export default function BloodBank({ hospitalId }) {
  const toast = useToast();
  const { blood, reloadBlood, touched } = useLive();
  if (!blood) return <div className="card p-4 text-ink2">Loading blood bank…</div>;

  async function act(incidentId, action) {
    try {
      await post(`/api/hospitals/${hospitalId}/blood/holds/${incidentId}/${action}`, action === 'release' ? { reason: 'Released by hospital staff' } : {});
      toast(action === 'confirm' ? 'Hold confirmed' : 'Hold released: bags back in stock', 'ok');
      reloadBlood(hospitalId);
    } catch (err) {
      toast(err.message, 'error');
      reloadBlood(hospitalId); // 404/409: someone else already changed it, show the truth
    }
  }

  return (
    <div className="card">
      <div className="card-h">Blood bank</div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3">
        {blood.groups.map((g) => (
          <div key={g.bloodGroup} className="border border-line rounded p-2">
            <div className="flex items-center justify-between">
              <b className="text-base">{g.bloodGroup.replace('_POS', '+').replace('_NEG', '−')}</b>
              <span className="num text-lg font-bold">{g.available}</span>
            </div>
            <div className="text-[11px] text-ink2 num">held {g.pending} · confirmed {g.confirmed}</div>
            <div className="flex gap-1 mt-1 flex-wrap min-h-[18px]">
              {g.lowStock && <span className="text-[10px] font-bold border border-crit text-crit px-1 rounded-sm">LOW STOCK</span>}
              {g.nearExpiry > 0 && <span className="text-[10px] font-bold border border-warn text-warn px-1 rounded-sm">{g.nearExpiry} NEAR EXPIRY</span>}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-line">
        <div className="px-3 py-2 text-xs font-bold uppercase tracking-wide text-ink2">Active holds</div>
        {blood.holds.length === 0 && <div className="px-3 pb-3 text-ink2">No blood is on hold for incoming patients.</div>}
        {blood.holds.map((h) => (
          <div key={h.incidentId} className={`px-3 py-2 border-t border-soft flex items-center gap-3 flex-wrap ${touched[h.incidentId] ? 'flash-crit' : ''}`}>
            <Badge value={h.state === 'PENDING' ? 'CRITICAL' : 'NORMAL'}>{h.state}</Badge>
            <div className="flex-1 min-w-[140px]">
              <b className="num">{h.units.length} × {[...new Set(h.units.map((u) => u.bloodGroup.replace('_POS', '+').replace('_NEG', '−')))].join(', ')}</b>
              <div className="text-xs text-ink2">{h.incident?.type || 'Incoming patient'}</div>
            </div>
            {h.state === 'PENDING' && h.expiresAt && (
              <div className="text-xs">expires in <Countdown until={h.expiresAt} /></div>
            )}
            {h.state === 'PENDING' && (
              <div className="flex gap-2">
                <button className="btn btn-primary btn-sm" onClick={() => act(h.incidentId, 'confirm')}>Confirm</button>
                <button className="btn btn-sm" onClick={() => act(h.incidentId, 'release')}>Release</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
