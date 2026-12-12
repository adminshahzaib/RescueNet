// SimulationControls.jsx: start / pause / speed / trigger crash / reset the demo simulation.
// The current state comes live from the server (simulation_status socket event).
import { useState } from 'react';
import { post } from '../../api.js';
import { useLive } from '../../LiveContext.jsx';
import { useToast } from '../../Toast.jsx';

export default function SimulationControls() {
  const toast = useToast();
  const { simulation: s } = useLive();
  const [speed, setSpeed] = useState(1);

  // Every button is the same: POST to an endpoint, show the server's message if it refuses (409).
  async function call(path, body) {
    try { await post(`/api/simulate/${path}`, body); }
    catch (err) { toast(err.message, 'error'); }
  }

  const running = s.status === 'RUNNING';
  const pct = s.totalSeconds ? Math.round((s.elapsedSeconds / s.totalSeconds) * 100) : 0;

  return (
    <div className="card">
      <div className="card-h">Simulation: Highway Trauma (AMB-12 to City General)</div>
      <div className="p-3">
        <div className="flex items-center gap-4 mb-3 flex-wrap">
          <div>State <b>{s.status}</b></div>
          <div>Speed <b className="num">{s.speed || speed}x</b></div>
          <div>Time <b className="num">{s.elapsedSeconds || 0} / {s.totalSeconds || 32} s</b></div>
          {s.crashTriggered && <b className="text-crit">VITAL CRASH TRIGGERED</b>}
        </div>
        <div className="h-2 bg-soft rounded mb-3"><div className="h-2 bg-ink rounded" style={{ width: `${pct}%` }} /></div>
        {s.lastError && <div className="err mb-2">Last error: {s.lastError}</div>}

        <div className="flex gap-2 flex-wrap items-center">
          <select className="input w-28" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
            <option value={1}>1x</option><option value={2}>2x</option><option value={5}>5x</option>
          </select>
          <button className="btn btn-primary" disabled={running} onClick={() => call('start', { speed })}>
            {s.status === 'PAUSED' ? 'Resume' : 'Start'}
          </button>
          <button className="btn" disabled={!running} onClick={() => call('pause')}>Pause</button>
          <button className="btn" onClick={() => call('speed', { speed })}>Apply speed</button>
          <button className="btn btn-danger" onClick={() => call('trigger-crash')}>Trigger vital crash</button>
          <button className="btn" onClick={() => call('reset')}>Reset</button>
        </div>
        <p className="text-xs text-ink2 mt-2">Crash works only while the patient is TRANSPORTING. Reset restores bays, blood and ambulance state.</p>
      </div>
    </div>
  );
}
