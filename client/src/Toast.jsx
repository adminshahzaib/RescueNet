// Toast.jsx: small messages in the bottom-right corner (errors, confirmations).
// Usage in any component:  const toast = useToast();  toast('Saved');  toast('Failed', 'error');
import { createContext, useCallback, useContext, useState } from 'react';

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);

  const toast = useCallback((text, kind = 'info') => {
    const id = Math.random();
    setItems((list) => [...list, { id, text, kind }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 5000); // auto-hide
  }, []);

  const color = { info: 'border-ink', error: 'border-crit', ok: 'border-ok' };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="fixed bottom-3 right-3 z-[2000] flex flex-col gap-2 w-80">
        {items.map((t) => (
          <div key={t.id} className={`bg-white border border-line border-l-4 ${color[t.kind]} rounded px-3 py-2 shadow`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
