// Drawer.jsx: a panel that slides in from the right (used for forms and the dispatch screen).
// Solid white surface with a plain dark overlay; closes with the X button or a click outside.
export default function Drawer({ title, onClose, children, width = 'max-w-md' }) {
  return (
    <div className="fixed inset-0 z-[1500] flex justify-end bg-slate-900/50" onClick={onClose}>
      <div className={`bg-white w-full ${width} h-full border-l border-line flex flex-col`} onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <h2 className="font-bold text-base">{title}</h2>
          <button className="btn btn-sm" onClick={onClose}>Close ✕</button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
