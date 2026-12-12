// AuditPanel.jsx: the immutable audit log (read only).
//   left : filterable, paged table (newest first)
//   right: inspector that shows BEFORE and AFTER side by side for the selected record
// Filter dropdown values come from GET /api/admin/audit/facets.
import { useEffect, useState } from 'react';
import { get } from '../../api.js';
import Badge from '../Badge.jsx';
import { useToast } from '../../Toast.jsx';

const LIMIT = 20;
const show = (v) => (v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export default function AuditPanel() {
  const toast = useToast();
  const [facets, setFacets] = useState({ actions: [], entities: [] });
  const [filters, setFilters] = useState({ action: '', entity: '', isSimulated: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0 });
  const [selected, setSelected] = useState(null);

  useEffect(() => { get('/api/admin/audit/facets').then(setFacets).catch(() => {}); }, []);

  useEffect(() => {
    const p = new URLSearchParams({ page, limit: LIMIT });
    if (filters.action) p.set('action', filters.action);
    if (filters.entity) p.set('entity', filters.entity);
    if (filters.isSimulated) p.set('isSimulated', filters.isSimulated);
    if (filters.from) p.set('from', new Date(filters.from).toISOString());
    if (filters.to) p.set('to', new Date(`${filters.to}T23:59:59`).toISOString()); // end of that day
    get(`/api/admin/audit?${p}`).then(setData).catch((e) => toast(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, page]);

  const set = (k) => (e) => { setFilters({ ...filters, [k]: e.target.value }); setPage(1); };

  // Union of the keys of before and after: one row per changed field.
  const keys = selected ? [...new Set([...Object.keys(selected.before || {}), ...Object.keys(selected.after || {})])] : [];

  return (
    <div className="grid xl:grid-cols-[1.3fr_1fr] gap-3 items-start">
      <div className="card">
        <div className="card-h">Audit log ({data.total} records)</div>
        <div className="p-3 grid grid-cols-2 md:grid-cols-5 gap-2 border-b border-soft">
          <select className="input" value={filters.action} onChange={set('action')}>
            <option value="">All actions</option>{facets.actions.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select className="input" value={filters.entity} onChange={set('entity')}>
            <option value="">All entities</option>{facets.entities.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select className="input" value={filters.isSimulated} onChange={set('isSimulated')}>
            <option value="">Real + simulated</option><option value="false">Real only</option><option value="true">Simulated only</option>
          </select>
          <input className="input" type="date" value={filters.from} onChange={set('from')} title="From" />
          <input className="input" type="date" value={filters.to} onChange={set('to')} title="To" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className="th">Time</th><th className="th">Actor</th><th className="th">Action</th><th className="th">Entity</th></tr></thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id} onClick={() => setSelected(r)} className={`cursor-pointer ${selected?.id === r.id ? 'bg-slate-100' : ''}`}>
                  <td className="td num text-xs whitespace-nowrap">{new Date(r.at).toLocaleString()}</td>
                  <td className="td text-xs">{r.actor?.name || r.actorLabel}{r.isSimulated && <span className="ml-1 text-[10px] font-bold bg-[#FACC15] text-[#111827] px-1 rounded-sm">SIM</span>}</td>
                  <td className="td text-xs font-semibold">{r.action}</td>
                  <td className="td text-xs">{r.entity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="p-3 flex items-center gap-2 text-xs">
          <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
          <span className="num">Page {page} of {Math.max(1, Math.ceil(data.total / LIMIT))}</span>
          <button className="btn btn-sm" disabled={page * LIMIT >= data.total} onClick={() => setPage(page + 1)}>Older</button>
        </div>
      </div>

      <div className="card">
        <div className="card-h">Record inspector</div>
        {!selected && <div className="p-4 text-ink2">Select a record to compare what it looked like before and after.</div>}
        {selected && (
          <div className="p-3">
            <div className="font-bold">{selected.action}</div>
            <div className="text-xs text-ink2 mb-2">
              {selected.actor ? `${selected.actor.name} (${selected.actor.email})` : selected.actorLabel} · <Badge value={selected.role || 'CLOSED'} /> · {selected.entity} <span className="num">{selected.entityId}</span>
            </div>
            {keys.length === 0 ? <div className="text-ink2">No field changes were recorded for this action.</div> : (
              <table className="w-full text-xs">
                <thead><tr><th className="th">Field</th><th className="th">Before</th><th className="th">After</th></tr></thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k} className="bg-amber-50">
                      <td className="td font-semibold">{k}</td>
                      <td className="td num break-all text-crit">{show(selected.before?.[k])}</td>
                      <td className="td num break-all text-ok">{show(selected.after?.[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
