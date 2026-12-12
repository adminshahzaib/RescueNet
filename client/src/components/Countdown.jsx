// Countdown.jsx: live mm:ss until a time (used for the 30-minute blood hold timer).
// It re-renders every second; the digits are monospace so they do not jump.
import { useEffect, useState } from 'react';

export default function Countdown({ until }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const secondsLeft = Math.max(0, Math.floor((new Date(until) - now) / 1000));
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const urgent = secondsLeft < 300; // last 5 minutes turn red
  return <span className={`num font-bold ${urgent ? 'text-crit' : 'text-ink'}`}>{mm}:{ss}</span>;
}
