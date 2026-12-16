import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppStatus, Settings, Theme } from '../shared/types.ts';
import { api } from './api.ts';

interface AppContextValue {
  settings: Settings | null;
  status: AppStatus | null;
  error: string | null;
  refresh: () => Promise<void>;
  setSettings: (s: Settings) => void;
  setTheme: (t: Theme) => Promise<void>;
  /** Increments whenever contacts change elsewhere (e.g. Quick Add) so lists can reload. */
  dataVersion: number;
  bumpData: () => void;
}

type Loaded = { settings: Settings; status: AppStatus } | { error: string };

async function load(): Promise<Loaded> {
  try {
    const [settings, status] = await Promise.all([api.settings(), api.status()]);
    return { settings, status };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Cannot reach the Pipeline server.' };
  }
}

const Ctx = createContext<AppContextValue | null>(null);

export function applyTheme(t: Theme): void {
  document.documentElement.classList.toggle('dark', t === 'dark');
  try {
    localStorage.setItem('pipeline-theme', t);
  } catch {
    /* storage unavailable; theme still applies for this session */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);

  const apply = useCallback((r: Loaded) => {
    if ('error' in r) {
      setError(r.error);
      return;
    }
    setSettings(r.settings);
    setStatus(r.status);
    applyTheme(r.settings.theme);
    setError(null);
  }, []);

  const refresh = useCallback(async () => apply(await load()), [apply]);

  useEffect(() => {
    let live = true;
    void load().then((r) => {
      if (live) apply(r);
    });
    return () => {
      live = false;
    };
  }, [apply]);

  const setTheme = useCallback(async (t: Theme) => {
    applyTheme(t);
    setSettings(await api.saveSettings({ theme: t }));
  }, []);

  return (
    <Ctx.Provider
      value={{ settings, status, error, refresh, setSettings, setTheme, dataVersion, bumpData }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
