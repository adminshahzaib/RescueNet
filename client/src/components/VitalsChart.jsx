// VitalsChart.jsx: a tiny SVG trend chart (no chart library).
// Two lines on one scale: systolic pressure (solid) and SpO2 (dashed).
// The red dashed line at 90 is the critical limit for BOTH values; red dots are critical readings.
export default function VitalsChart({ readings = [] }) {
  const W = 360, H = 110, PAD = 22;
  const MIN = 50, MAX = 200;                       // value range shown
  const y = (v) => PAD / 2 + (H - PAD) * (1 - (v - MIN) / (MAX - MIN));
  const x = (i) => PAD + (readings.length < 2 ? (W - 2 * PAD) / 2 : (i * (W - 2 * PAD)) / (readings.length - 1));
  const line = (key) => readings.map((r, i) => `${x(i)},${y(r[key])}`).join(' ');

  if (!readings.length) return <div className="text-ink2 text-xs py-4">No vitals received yet.</div>;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-28 bg-white border border-soft rounded">
      <line x1={PAD} x2={W - PAD} y1={y(90)} y2={y(90)} stroke="#B91C1C" strokeDasharray="4 3" strokeWidth="1" />
      <text x={W - PAD + 2} y={y(90) + 3} fontSize="9" fill="#B91C1C">90</text>
      <polyline points={line('systolic')} fill="none" stroke="#0F172A" strokeWidth="1.5" />
      <polyline points={line('spo2')} fill="none" stroke="#475569" strokeWidth="1.5" strokeDasharray="3 2" />
      {readings.map((r, i) => (r.isCritical ? (
        <circle key={r.id} cx={x(i)} cy={y(Math.min(r.systolic, r.spo2))} r="3.5" fill="#DC2626" />
      ) : null))}
      <text x={PAD} y={H - 2} fontSize="9" fill="#475569">solid = systolic, dashed = SpO2</text>
    </svg>
  );
}
