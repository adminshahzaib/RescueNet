// Badge.jsx: one coloured tag for any status word (incident, ambulance, hospital, severity).
// Colour rule: strong colours are ONLY for operational meaning.
//   crimson = CRITICAL | amber = URGENT, BUSY, DISPATCHED, ON_SCENE
//   green = NORMAL, AVAILABLE | violet = DIVERT, TRANSPORTING | grey = everything finished/neutral
const STYLES = {
  CRITICAL: 'bg-crit text-white border-crit',
  URGENT: 'bg-amber-100 text-warn border-warn',
  BUSY: 'bg-amber-100 text-warn border-warn',
  DISPATCHED: 'bg-amber-100 text-warn border-warn',
  ON_SCENE: 'bg-amber-100 text-warn border-warn',
  NORMAL: 'bg-green-100 text-ok border-ok',
  AVAILABLE: 'bg-green-100 text-ok border-ok',
  DIVERT: 'bg-divert text-white border-divert',
  TRANSPORTING: 'bg-violet-100 text-divert border-divert',
  ARRIVED_AT_ER: 'bg-slate-200 text-ink border-ink2',
  OPEN: 'bg-white text-ink border-ink',
};
const NEUTRAL = 'bg-slate-100 text-ink2 border-line';

export default function Badge({ value, children }) {
  if (!value) return null;
  return (
    <span className={`inline-block border rounded-sm px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${STYLES[value] || NEUTRAL}`}>
      {children || value.replace(/_/g, ' ')}
    </span>
  );
}
