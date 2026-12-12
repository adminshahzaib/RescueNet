// Admin.jsx: the system administrator console. Tabs keep each area small and focused:
//   KPIs & Simulation | Users & Fleet | Audit log | Live map
import { useState } from 'react';
import { useLive } from '../LiveContext.jsx';
import CityMap from '../components/CityMap.jsx';
import KpiPanel from '../components/admin/KpiPanel.jsx';
import SimulationControls from '../components/admin/SimulationControls.jsx';
import UsersPanel from '../components/admin/UsersPanel.jsx';
import FleetPanel from '../components/admin/FleetPanel.jsx';
import AuditPanel from '../components/admin/AuditPanel.jsx';

const TABS = ['KPIs & Simulation', 'Users & Fleet', 'Audit log', 'Live map'];

export default function Admin() {
  const { hospitals, ambulances, incidents } = useLive();
  const [tab, setTab] = useState(TABS[0]);
  const [people, setPeople] = useState('users'); // sub-tab inside "Users & Fleet"

  return (
    <div>
      <div className="flex border-b border-line mb-3">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 font-semibold border-b-2 -mb-px ${tab === t ? 'border-ink text-ink' : 'border-transparent text-ink2 hover:text-ink'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'KPIs & Simulation' && (
        <div className="grid xl:grid-cols-[1fr_420px] gap-3 items-start">
          <KpiPanel />
          <SimulationControls />
        </div>
      )}

      {tab === 'Users & Fleet' && (
        <>
          <div className="flex gap-2 mb-3">
            <button className={`btn btn-sm ${people === 'users' ? 'btn-primary' : ''}`} onClick={() => setPeople('users')}>Users</button>
            <button className={`btn btn-sm ${people === 'fleet' ? 'btn-primary' : ''}`} onClick={() => setPeople('fleet')}>Ambulances and hospitals</button>
          </div>
          {people === 'users' ? <UsersPanel /> : <FleetPanel />}
        </>
      )}

      {tab === 'Audit log' && <AuditPanel />}

      {tab === 'Live map' && (
        <div className="card overflow-hidden" style={{ height: 'calc(100vh - 150px)' }}>
          <CityMap hospitals={hospitals} ambulances={ambulances} incidents={incidents} />
        </div>
      )}
    </div>
  );
}
