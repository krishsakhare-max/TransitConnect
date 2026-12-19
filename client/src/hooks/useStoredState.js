import { useCallback, useState } from "react";

export function useStoredState(storageKey, initialValue) {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw !== null ? JSON.parse(raw) : initialValue;
    } catch {
      return initialValue;
    }
  });

  const setStoredValue = useCallback(
    (next) => {
      setValue((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        try {
          if (resolved === undefined || resolved === null) {
            window.localStorage.removeItem(storageKey);
          } else {
            window.localStorage.setItem(storageKey, JSON.stringify(resolved));
          }
        } catch {
          // Ignore storage quota errors
        }
        return resolved;
      });
    },
    [storageKey],
  );

  return [value, setStoredValue];
}
