import type { AppStatus, Settings } from '../shared/types.ts';

export class ApiError extends Error {}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error ?? `Request failed (${res.status})`;
    throw new ApiError(msg);
  }
  return data as T;
}

export const api = {
  status: () => request<AppStatus>('GET', '/api/status'),
  settings: () => request<Settings>('GET', '/api/settings'),
  saveSettings: (s: Partial<Settings>) => request<Settings>('PUT', '/api/settings', s),
  backupNow: () => request<{ file: string; backups: string[] }>('POST', '/api/backup/run'),
  backups: () => request<{ backups: string[] }>('GET', '/api/backup/list'),
  importBackup: (json: unknown) =>
    request<{ contacts: number; activities: number; tasks: number; deals: number }>(
      'POST',
      '/api/import',
      json,
    ),
  loadDemo: () => request<{ contacts: number }>('POST', '/api/demo/load'),
  clearDemo: () => request<{ removed: number }>('DELETE', '/api/demo'),
};
