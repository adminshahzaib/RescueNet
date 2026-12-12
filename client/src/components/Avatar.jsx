// Avatar.jsx: small square picture. Shows the image if one is given, otherwise the initials.
// Used for users (initials of the name) and ambulances (call sign like "AMB-12").
export default function Avatar({ name = '?', src, size = 32 }) {
  const initials = name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const style = { width: size, height: size, fontSize: size * 0.38 };
  if (src) return <img src={src} alt={name} style={style} className="rounded object-cover border border-line" />;
  return (
    <div style={style} className="rounded bg-slate-700 text-white font-bold flex items-center justify-center shrink-0">
      {initials}
    </div>
  );
}
