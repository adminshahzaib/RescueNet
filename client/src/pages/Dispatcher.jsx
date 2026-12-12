// Dispatcher.jsx: the dispatcher workspace (two columns).
//   LEFT : live city map with layer toggles
//   RIGHT: triage queue. The same column switches to "New incident" and "Dispatch" forms,
//          so the map stays visible and clickable while you work.
import { useState } from 'react';
import { useLive } from '../LiveContext.jsx';
import CityMap from '../components/CityMap.jsx';
import IncidentCard from '../components/IncidentCard.jsx';
import NewIncidentForm from '../components/NewIncidentForm.jsx';
import DispatchPanel from '../components/DispatchPanel.jsx';

const SEVERITY_ORDER = { CRITICAL: 0, URGENT: 1, STANDARD: 2 };

export default function Dispatcher() {
  const { hospitals, ambulances, incidents, touched } = useLive();
  const [layers, setLayers] = useState({ incidents: true, ambulances: true, hospitals: true });
  const [panel, setPanel] = useState({ mode: 'queue' }); // 'queue' | 'new' | 'dispatch'
  const [selectedId, setSelectedId] = useState(null);
  const [picked, setPicked] = useState(null);             // point clicked on the map

  // Most severe first, then oldest first.
  const queue = [...incidents].sort((a, b) =>
    (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]) || (new Date(a.createdAt) - new Date(b.createdAt)));

  const toggle = (key) => setLayers({ ...layers, [key]: !layers[key] });
  const backToQueue = () => { setPanel({ mode: 'queue' }); setPicked(null); };

  return (
    <div className="grid lg:grid-cols-[1fr_440px] gap-3" style={{ height: 'calc(100vh - 90px)' }}>
      {/* LEFT: map */}
      <div className="card flex flex-col overflow-hidden">
        <div className="card-h">
          <span>Live city map</span>
          <span className="flex gap-4 normal-case font-semibold">
            {['incidents', 'ambulances', 'hospitals'].map((k) => (
              <label key={k} className="flex items-center gap-1 capitalize cursor-pointer">
                <input type="checkbox" checked={layers[k]} onChange={() => toggle(k)} /> {k}
              </label>
            ))}
          </span>
        </div>
        <div className="flex-1 min-h-[300px]">
          <CityMap hospitals={hospitals} ambulances={ambulances} incidents={incidents} layers={layers}
            selectedId={selectedId} onSelectIncident={setSelectedId}
            onPick={panel.mode === 'new' ? (lat, lng) => setPicked({ lat, lng }) : undefined} picked={picked} />
        </div>
      </div>

      {/* RIGHT: queue / forms */}
      <div className="card flex flex-col overflow-hidden">
        {panel.mode === 'queue' && (
          <>
            <div className="card-h">
              <span>Triage queue ({queue.length})</span>
              <button className="btn btn-primary btn-sm" onClick={() => setPanel({ mode: 'new' })}>+ New incident</button>
            </div>
            <div className="overflow-y-auto flex-1">
              {queue.length === 0 && <div className="p-4 text-ink2">No active incidents. All units are standing by.</div>}
              {queue.map((i) => (
                <IncidentCard key={i.id} incident={i} selected={i.id === selectedId} flashing={touched[i.id]}
                  onSelect={() => setSelectedId(i.id)} onDispatch={() => setPanel({ mode: 'dispatch', incident: i })} />
              ))}
            </div>
          </>
        )}
        {panel.mode === 'new' && (
          <>
            <div className="card-h">New incident</div>
            <div className="overflow-y-auto flex-1">
              <NewIncidentForm picked={picked} onPickText={(lat, lng) => setPicked({ lat, lng })}
                onBack={backToQueue}
                onCreated={(incident) => { setPicked(null); setPanel({ mode: 'dispatch', incident }); }} />
            </div>
          </>
        )}
        {panel.mode === 'dispatch' && (
          <>
            <div className="card-h">{panel.incident.status === 'OPEN' ? 'Dispatch' : 'Reassign'}</div>
            <div className="overflow-y-auto flex-1">
              <DispatchPanel incident={panel.incident} onBack={backToQueue} onDone={backToQueue} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
