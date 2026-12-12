// Field.jsx: label + input + red error text, so every form shows 422 errors the same way.
// "error" is the message for this field (from fieldErrors() in api.js).
export default function Field({ label, error, children, className = '' }) {
  return (
    <div className={`mb-3 ${className}`}>
      {label && <label className="label">{label}</label>}
      {children}
      {error && <div className="err">{error}</div>}
    </div>
  );
}
