import type { AppState, HostInfo, Learning, NewRule, NamedWorkflow, Principle, ProjectConfig, RunDetail, RunSummary, Workflow } from './types';

export class ApiError extends Error {
  constructor(message: string, readonly errors: string[] = []) {
    super(message);
  }
}

// The project the page was loaded for: the server refuses a write meant for another project, e.g.
// from a tab left open after another tab switched projects.
let openRoot = '';
export const setOpenRoot = (root: string) => (openRoot = root);

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    // The server refuses writes without this header, so a page from another site cannot send them.
    headers: method === 'POST' ? { 'Content-Type': 'application/json', 'X-Forge': '1', ...(openRoot ? { 'X-Forge-Root': encodeURIComponent(openRoot) } : {}) } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || data.errors?.join('; ') || res.statusText, data.errors || []);
  return data as T;
}

type ProjectList = { current: string; projects: { path: string; name: string; saved: boolean; found: boolean }[] };
type WorkflowsState = { default: string | null; workflows: NamedWorkflow[] };

export const api = {
  state: () => request<AppState>('GET', '/api/state'),
  projects: () => request<ProjectList>('GET', '/api/projects'),
  openProject: (path: string) => request<ProjectList>('POST', '/api/project', { path }),
  forgetProject: (path: string) => request<ProjectList>('POST', '/api/project-forget', { path }),
  agent: (name: string) => request<{ name: string; path: string; content: string }>('GET', `/api/agent?name=${encodeURIComponent(name)}`),
  skill: (name: string) => request<{ name: string; path: string; content: string }>('GET', `/api/skill?name=${encodeURIComponent(name)}`),
  dirs: (path: string) => request<{ path: string; parent: string; forge: boolean; dirs: { name: string; forge: boolean }[] }>('GET', `/api/dirs?path=${encodeURIComponent(path)}`),
  validate: (workflow: Workflow, name: string) => request<{ errors: string[] }>('POST', '/api/validate', { workflow, name }),
  save: (name: string, workflow: Workflow, previous?: string) => request<WorkflowsState & { path: string }>('POST', '/api/save', { name, previous, workflow }),
  remove: (name: string) => request<WorkflowsState>('POST', '/api/delete', { name }),
  setDefault: (name: string) => request<WorkflowsState>('POST', '/api/default', { name }),
  runs: () => request<{ runs: RunSummary[] }>('GET', '/api/runs'),
  run: (dir: string) => request<RunDetail>('GET', `/api/run?dir=${encodeURIComponent(dir)}`),
  archiveRun: (dir: string, archived: boolean) => request<{ run: RunSummary }>('POST', '/api/run-archive', { dir, archived }),
  deleteRun: (dir: string) => request<{ ok: true }>('POST', '/api/run-delete', { dir }),
  learning: () => request<Learning>('GET', '/api/learning'),
  writeRule: (rule: NewRule) => request<Learning & { file: string }>('POST', '/api/rule', { rule }),
  editRule: (file: string, text: string) => request<Learning>('POST', '/api/rule-edit', { file, text }),
  deleteRule: (file: string) => request<Learning>('POST', '/api/rule-delete', { file }),
  runFile: (dir: string, file: string) => request<{ content: string }>('GET', `/api/run-file?dir=${encodeURIComponent(dir)}&file=${encodeURIComponent(file)}`),
  config: () => request<{ config: ProjectConfig; options: { via: Record<string, string[]>; runtime: string[] }; defaults: ProjectConfig }>('GET', '/api/config'),
  host: () => request<HostInfo>('GET', '/api/host'),
  principles: () => request<{ principles: Principle[] }>('GET', '/api/principles'),
  savePrinciple: (name: string, text: string, create: boolean) => request<{ principles: Principle[] }>('POST', '/api/principle', { name, text, create }),
  deletePrinciple: (name: string) => request<{ principles: Principle[] }>('POST', '/api/principle-delete', { name }),
  saveConfig: (config: ProjectConfig) => request<{ config: ProjectConfig }>('POST', '/api/config', { config }),
  copy: (folder: string, name: string, workflow: Workflow, overwrite = false) => request<{ warnings: string[] }>('POST', '/api/copy', { folder, name, workflow, overwrite }),
};
