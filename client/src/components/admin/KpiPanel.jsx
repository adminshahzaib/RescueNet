// KpiPanel.jsx: numbers for the admin: incidents, timings, clinical alerts, hospitals, fleet.
// Data: GET /api/admin/analytics/kpis (last 7 days, real data only unless the box is ticked).
import { useEffect, useState } from 'react';
import { get } from '../../api.js';
import { useToast } from '../../Toast.jsx';

const mins = (sec) => (sec == null ? '—' : `${(sec / 60).toFixed(1)} min`);

function Tile({ label, value, tone }) {
  const color = tone === 'crit' ? 'text-crit' : tone === 'divert' ? 'text-divert' : 'text-ink';
  return (
    <div className="card p-3">
      <div className="label">{label}</div>
      <div className={`num text-2xl font-bold ${color}`}>{value ?? '—'}</div>
    </div>
  );
}

export default function KpiPanel() {
  const toast = useToast();
  const [k, setK] = useState(null);
  const [withSim, setWithSim] = useState(false);

  useEffect(() => {
    get(`/api/admin/analytics/kpis?includeSimulated=${withSim}`).then(setK).catch((e) => toast(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withSim]);

  if (!k) return <div className="text-ink2">Loading KPIs…</div>;
  const i = k.incidents, c = k.clinical, f = k.fleet;

  return (
    <div>
      <label className="flex items-center gap-2 mb-3 text-xs font-semibold">
        <input type="checkbox" checked={withSim} onChange={(e) => setWithSim(e.target.checked)} />
        Include simulated data (default: real data only, last 7 days)
      </label>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Tile label="Incidents" value={i.total} />
        <Tile label="Completed" value={i.completed} />
        <Tile label="Cancelled" value={i.cancelled} />
        <Tile label="DIVERT overrides" value={i.divertOverrides} tone="divert" />
        <Tile label="Avg dispatch time" value={mins(i.avgDispatchSeconds)} />
        <Tile label="Avg transport time" value={mins(i.avgTransportSeconds)} />
        <Tile label="Avg handover time" value={mins(i.avgHandoverSeconds)} />
        <Tile label="Hospitals on DIVERT" value={k.hospitalsOnDivert} tone="divert" />
        <Tile label="Critical readings" value={c.criticalReadings} tone="crit" />
        <Tile label="Patients with critical vitals" value={c.incidentsWithCriticalVitals} tone="crit" />
        <Tile label="Blood holds placed" value={c.bloodHolds?.placed} />
        <Tile label="Blood holds confirmed" value={c.bloodHolds?.confirmed} />
        <Tile label="Fleet size" value={f?.total} />
        <Tile label="Fleet utilisation" value={f?.utilizationPct != null ? `${f.utilizationPct}%` : null} />
      </div>

      <div className="card mt-3 overflow-x-auto">
        <div className="card-h">Hospitals</div>
        <table className="w-full">
          <thead><tr><th className="th">Hospital</th><th className="th">Patients received</th><th className="th">Low blood groups</th></tr></thead>
          <tbody>
            {k.hospitals.map((h) => (
              <tr key={h.hospitalId || h.name}>
                <td className="td font-semibold">{h.name}</td>
                <td className="td num">{h.patientsReceived}</td>
                <td className="td">{h.lowBloodGroups?.length ? h.lowBloodGroups.join(', ') : 'none'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
