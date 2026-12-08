import type { AppState, NamedWorkflow, ProjectConfig, RunDetail, RunSummary, Workflow } from './types';

export class ApiError extends Error {
  constructor(message: string, readonly errors: string[] = []) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    // The server refuses writes without this header, so a page from another site cannot send them.
    headers: method === 'POST' ? { 'Content-Type': 'application/json', 'X-Forge': '1' } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || data.errors?.join('; ') || res.statusText, data.errors || []);
  return data as T;
}

type WorkflowsState = { default: string | null; workflows: NamedWorkflow[] };

export const api = {
  state: () => request<AppState>('GET', '/api/state'),
  skill: (name: string) => request<{ name: string; path: string; content: string }>('GET', `/api/skill?name=${encodeURIComponent(name)}`),
  dirs: (path: string) => request<{ path: string; parent: string; forge: boolean; dirs: { name: string; forge: boolean }[] }>('GET', `/api/dirs?path=${encodeURIComponent(path)}`),
  validate: (workflow: Workflow, name: string) => request<{ errors: string[] }>('POST', '/api/validate', { workflow, name }),
  save: (name: string, workflow: Workflow, previous?: string) => request<WorkflowsState & { path: string }>('POST', '/api/save', { name, previous, workflow }),
  remove: (name: string) => request<WorkflowsState>('POST', '/api/delete', { name }),
  setDefault: (name: string) => request<WorkflowsState>('POST', '/api/default', { name }),
  runs: () => request<{ runs: RunSummary[] }>('GET', '/api/runs'),
  run: (dir: string) => request<RunDetail>('GET', `/api/run?dir=${encodeURIComponent(dir)}`),
  runFile: (dir: string, file: string) => request<{ content: string }>('GET', `/api/run-file?dir=${encodeURIComponent(dir)}&file=${encodeURIComponent(file)}`),
  config: () => request<{ config: ProjectConfig; options: { via: Record<string, string[]>; runtime: string[] } }>('GET', '/api/config'),
  saveConfig: (config: ProjectConfig) => request<{ config: ProjectConfig }>('POST', '/api/config', { config }),
  copy: (folder: string, name: string, workflow: Workflow, overwrite = false) => request<{ warnings: string[] }>('POST', '/api/copy', { folder, name, workflow, overwrite }),
};
