// Login.jsx: split screen. Left = photo panel (optional image), right = sign-in form.
// Errors: 422 -> shown under the field, 401 -> one clear "invalid credentials" message.
// The demo chips fill the form with a seeded account (password Password123!) for quick testing.
import { useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { fieldErrors } from '../api.js';
import Field from '../components/Field.jsx';

const DEMO = [
  ['Dispatcher', 'dispatcher@rescuenet.demo'],
  ['Paramedic AMB-12', 'paramedic@rescuenet.demo'],
  ['Paramedic AMB-01', 'paramedic2@rescuenet.demo'],
  ['City General staff', 'staff.citygeneral@rescuenet.demo'],
  ['Capital Medical staff', 'staff.capital@rescuenet.demo'],
  ['Admin', 'admin@rescuenet.demo'],
];

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});   // field errors from a 422
  const [message, setMessage] = useState(''); // general message (401, network)
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErrors({});
    setMessage('');
    setBusy(true);
    try {
      await login(email, password); // on success AuthContext sets the user and App redirects
    } catch (err) {
      const fields = fieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      else setMessage(err.status === 401 ? 'Invalid e-mail or password.' : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen grid md:grid-cols-2">
      {/* Left panel. Put a real photo at client/public/login-bg.jpg (ambulance crew or ER bay).
          If the file is missing the plain slate panel is shown. */}
      <div className="relative bg-slate-800 hidden md:flex items-end">
        <img src="/login-bg.jpg" alt="" className="absolute inset-0 w-full h-full object-cover"
          onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        <div className="absolute inset-0 bg-slate-900/70" /> {/* dark scrim so the text stays sharp */}
        <div className="relative p-10 text-white max-w-md">
          <div className="text-3xl font-bold tracking-wide mb-3">RESCUENET</div>
          <p className="text-slate-200">Pre-hospital coordination and clinical telemetry.
            Dispatch, ambulance crews and receiving emergency departments on one live board.</p>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 bg-white">
        <form onSubmit={submit} className="w-full max-w-sm" noValidate>
          <h1 className="text-xl font-bold mb-1">Sign in</h1>
          <p className="text-ink2 mb-5">Use the account issued by your system administrator.</p>

          <Field label="E-mail" error={errors.email}>
            <input className={`input ${errors.email ? 'input-err' : ''}`} type="email" value={email}
              onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
          </Field>
          <Field label="Password" error={errors.password}>
            <input className={`input ${errors.password ? 'input-err' : ''}`} type="password" value={password}
              onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </Field>

          {message && <div className="border border-crit text-crit bg-red-50 rounded px-3 py-2 mb-3">{message}</div>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>

          <div className="mt-6 border-t border-soft pt-4">
            <div className="label">Demo accounts (development only)</div>
            <div className="flex flex-wrap gap-2">
              {DEMO.map(([name, mail]) => (
                <button key={mail} type="button" className="btn btn-sm"
                  onClick={() => { setEmail(mail); setPassword('Password123!'); setErrors({}); setMessage(''); }}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
