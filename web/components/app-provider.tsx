"use client";

import * as React from "react";
import { api } from "@/lib/api";
import type { A2Message, Catalog, EstateEvent, Health, Resource, UserAction } from "@/lib/types";

interface A2LogEntry {
  id: number;
  dir: "in" | "out";
  msg: A2Message | { userAction: UserAction };
}

interface AppState {
  resources: Resource[];
  events: EstateEvent[];
  health: Health | null;
  catalog: Catalog | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  a2log: A2LogEntry[];
  logA2: (dir: "in" | "out", msgs: (A2Message | { userAction: UserAction })[]) => void;
  /** Operator passcode for live cloud calls. Kept in memory only, never stored. */
  operatorToken: string;
  setOperatorToken: (t: string) => void;
}

const Ctx = React.createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [resources, setResources] = React.useState<Resource[]>([]);
  const [events, setEvents] = React.useState<EstateEvent[]>([]);
  const [health, setHealth] = React.useState<Health | null>(null);
  const [catalog, setCatalog] = React.useState<Catalog | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [a2log, setA2log] = React.useState<A2LogEntry[]>([]);
  const [operatorToken, setOperatorToken] = React.useState("");
  const seq = React.useRef(0);

  const refresh = React.useCallback(async () => {
    try {
      const e = await api.estate();
      setResources(e.resources);
      setEvents(e.events);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The API is not reachable");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    refresh();
    api.health().then(setHealth).catch(() => setHealth(null));
    api.catalog().then(setCatalog).catch(() => setCatalog(null));
    const t = setInterval(refresh, 20000);
    return () => clearInterval(t);
  }, [refresh]);

  const logA2 = React.useCallback((dir: "in" | "out", msgs: (A2Message | { userAction: UserAction })[]) => {
    setA2log((prev) => [...msgs.map((msg) => ({ id: ++seq.current, dir, msg })).reverse(), ...prev].slice(0, 80));
  }, []);

  const value = React.useMemo(
    () => ({ resources, events, health, catalog, loading, error, refresh, a2log, logA2, operatorToken, setOperatorToken }),
    [resources, events, health, catalog, loading, error, refresh, a2log, logA2, operatorToken],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}
