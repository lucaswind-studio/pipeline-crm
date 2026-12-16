import { useEffect } from 'react';

/** Brief confirmation in the corner. No sound, no animation (nothing to reduce for reduced motion). */
export function Toast({ text, onDone }: { text: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(onDone, 2500);
    return () => clearTimeout(t);
  }, [text, onDone]);
  if (!text) return null;
  return (
    <div
      role="status"
      className="fixed right-4 bottom-4 z-50 rounded-lg bg-gray-900 px-4 py-3 text-sm font-medium text-white shadow-lg dark:bg-gray-100 dark:text-gray-900"
    >
      {text}
    </div>
  );
}
