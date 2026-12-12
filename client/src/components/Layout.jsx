// Layout.jsx: the frame around every signed-in screen.
//   1. DEMO banner (yellow) while a simulation is running or any incident is simulated
//   2. Top utility bar: role, facility/ambulance, simulation state, socket indicator, logout
//   3. Red alert banner when an urgent_clinical_alert arrives
import { useAuth } from '../AuthContext.jsx';
import { useLive } from '../LiveContext.jsx';
import Avatar from './Avatar.jsx';
import Badge from './Badge.jsx';

const ROLE_NAMES = {
  EMERGENCY_DISPATCHER: 'Dispatcher',
  AMBULANCE_PARAMEDIC: 'Paramedic',
  HOSPITAL_STAFF: 'Hospital staff',
  SYSTEM_ADMIN: 'System admin',
};

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const { connected, simulation, incidents, hospitals, ambulances, alert, dismissAlert } = useLive();

  // Which facility is this user bound to? (looked up by id in the live lists)
  let binding = '';
  if (user.hospital) binding = hospitals.find((h) => h.id === user.hospital)?.name || 'Hospital';
  if (user.ambulance) binding = ambulances.find((a) => a.id === user.ambulance)?.callSign || 'Ambulance';

  const demo = simulation.status !== 'IDLE' || incidents.some((i) => i.isSimulated);
  const alertIncident = alert && incidents.find((i) => i.id === alert.incidentId);

  return (
    <div className="min-h-screen flex flex-col">
      {demo && (
        <div className="bg-[#FACC15] text-[#111827] font-bold text-center text-xs tracking-widest py-1 uppercase">
          DEMO SIMULATION ACTIVE
        </div>
      )}

      <header className="bg-ink text-white px-4 py-2 flex items-center gap-4">
        <div className="font-bold tracking-wide">RESCUENET</div>
        <div className="flex items-center gap-2 text-slate-300">
          <Avatar name={user.name} size={28} />
          <div className="leading-tight">
            <div className="text-white text-xs font-semibold">{user.name}</div>
            <div className="text-[11px]">{ROLE_NAMES[user.role]}{binding && ` · ${binding}`}</div>
          </div>
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">SIM</span>
          <Badge value={simulation.status === 'IDLE' ? 'CLOSED' : simulation.status}>{simulation.status}</Badge>
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <span className={`inline-block w-2.5 h-2.5 rounded-full ${connected ? 'bg-green-500' : 'bg-red-500'}`} />
          {connected ? 'Live' : 'Reconnecting…'}
        </div>
        <button className="btn btn-sm" onClick={logout}>Log out</button>
      </header>

      {alert && (
        <div className="bg-crit text-white px-4 py-2 flex items-center gap-3 font-semibold flash-crit">
          <span className="uppercase tracking-wide text-xs border border-white px-1.5 py-0.5 rounded-sm">Critical alert</span>
          <span className="flex-1">
            {alertIncident ? `${alertIncident.type} · ${alertIncident.ambulance?.callSign || ''}` : 'Patient'} —{' '}
            {(alert.reasons || []).map((r) => r.replace(/_/g, ' ')).join(', ')} — blood: {alert.bloodGroup?.replace('_', ' ')}
            {alert.hold?.reserved ? ` (${alert.hold.reserved} units held)` : ''}
          </span>
          <button className="btn btn-sm text-ink" onClick={dismissAlert}>Acknowledge</button>
        </div>
      )}

      <main className="flex-1 p-3">{children}</main>
    </div>
  );
}
