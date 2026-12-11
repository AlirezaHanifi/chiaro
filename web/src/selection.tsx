import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

// The working selection of films (for Compare and "save as collection"), kept across views and
// reloads in localStorage. Order is the order of selection.

interface Selection {
  ids: number[];
  has: (id: number) => boolean;
  toggle: (id: number) => void;
  set: (ids: number[]) => void;
  clear: () => void;
}

const KEY = "chiaro.selection";
const Ctx = createContext<Selection | null>(null);

function load(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<number[]>(load);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(ids));
  }, [ids]);
  const toggle = useCallback((id: number) => setIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])), []);
  const value = useMemo<Selection>(
    () => ({ ids, has: (id) => ids.includes(id), toggle, set: setIds, clear: () => setIds([]) }),
    [ids, toggle],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSelection(): Selection {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSelection outside SelectionProvider");
  return v;
}
