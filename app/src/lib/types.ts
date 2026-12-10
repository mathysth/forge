// Mirrors scripts/lib/workflow.mjs and scripts/lib/skills.mjs: the server validates, these types only
// describe what it sends and accepts.

export type StopValue = 'never' | 'if-questions' | 'always';
export type ContextValue = 'main' | 'fresh';
export type WhenValue = 'always' | 'runtime';
export type InputValue = 'ticket' | 'merge-request' | 'text';
export type EffortValue = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface StepRule {
  if: string;
  then: 'switch' | 'stop';
  workflow?: string;
  ask?: boolean;
}

export interface Step {
  id: string;
  skill: string;
  args?: string;
  context?: ContextValue;
  agent?: string;
  model?: string;
  effort?: EffortValue;
  stop?: StopValue;
  verdict?: boolean;
  when?: WhenValue;
  map?: boolean;
  outputs?: string[];
  notes?: string;
  rules?: StepRule[];
}

export interface Loop {
  id: string;
  checks: string[];
  fix: string;
  max: number;
}

export interface Workflow {
  version: number;
  name?: string;
  description?: string;
  input?: InputValue;
  path?: string;
  notes?: string;
  steps: Step[];
  loops?: Loop[];
  layout?: Record<string, { x: number; y: number; z?: number }>;
}

export interface NamedWorkflow {
  name: string;
  workflow: Workflow;
}

export interface Skill {
  name: string;
  description: string;
  origin: string;
  path?: string;
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  workflow: Workflow;
}

export interface ModelChoice { value: string; name: string; version: string; id: string; text: string }
export interface ModelProvider { id: string; name: string; by: string; available: boolean; note?: string; models: ModelChoice[] }

export interface AppState {
  root: string;
  default: string | null;
  workflows: NamedWorkflow[];
  skills: Skill[];
  presets: Preset[];
  models?: ModelProvider[];
  folders: string[];
  enums: {
    context: ContextValue[];
    stop: StopValue[];
    when: WhenValue[];
    placeholders: string[];
    input: InputValue[];
    model: string[];
    effort: EffortValue[];
  };
}

export type RunStatus = 'in-progress' | 'waiting' | 'finished' | 'finished-with-issues' | 'switched';

export interface RunStep {
  id: string;
  skill: string;
  status: 'pending' | 'done' | 'skipped' | string;
  verdict: 'pass' | 'fail' | 'blocked' | null;
  runs: number;
  verdict_required: boolean;
  model?: string | null;
  effort?: string | null;
}

export interface RunSummary {
  dir: string;
  ticket_ref: string;
  ticket_id: string;
  title: string | null;
  workflow: string;
  base: string;
  created_at: string;
  updated_at: string;
  status: RunStatus;
  awaiting: { type: string } | null;
  worktree: string | null;
  archived?: boolean;
  steps: RunStep[];
}

export interface LearnedRule { file: string; title: string; source: string | null; enforced_by: string | null; evidence: string[]; updated: string; text: string }
export interface LearningRun {
  dir: string;
  ticket: string;
  workflow: string;
  created_at: string;
  updated: string;
  read_at: string | null;
  lessons: string | null;
  failing: { step: string; skill: string; verdict: string }[];
  questions: number;
  decisions: boolean;
}
export interface NewRule { id: string; title: string; body: string; evidence: string[] }
export interface Learning { enabled: boolean; rules_dir: string; runs_dir: string; rules: LearnedRule[]; runs: LearningRun[] }

export interface ContractRequirement {
  id: string;
  text: string;
  verify?: string;
  results?: Record<string, { status: string; evidence: string }>;
}

export interface RunDetail {
  run: RunSummary;
  files: string[];
  contract: { requirements?: ContractRequirement[] } | null;
  state: { steps: (RunStep & { history?: { round?: number; verdict?: string; report?: string; skipped?: string }[]; report?: string | null })[] };
}

export interface TrackerConfig {
  via?: string;
  repo?: string;
  base_url?: string;
  token_env?: string;
  api_key_env?: string;
  email_env?: string;
  team?: string;
  mcp_server?: string;
  dir?: string;
}

export interface ProjectConfig {
  version: number;
  project: { name: string; stack: string[]; report_language: string };
  tickets: { source: string } & Record<string, TrackerConfig | string>;
  branch: { base: string; pattern: string };
  worktree: { enabled: boolean; dir: string; copy: string[]; setup: string };
  checks: { on_edit: { match?: string; run: string; timeout?: number }[]; verify: { name?: string; run: string }[] };
  principles: string[];
  runtime: { kind: string; url: string; browser: string; start_hint: string; allowed_hosts: string[] };
  git: { blocked: string[] };
  learn: { auto: boolean };
  [key: string]: unknown;
}

export interface HostInfo {
  env: string[];
  cli: string[];
  mcp: { name: string; scope: 'user' | 'local' | 'project' }[];
  agents: { name: string; description: string; origin: string; path: string }[];
}

export interface Principle {
  name: string;
  origin: 'forge' | 'project';
  overrides: boolean;
  title: string;
  summary: string;
  text: string;
}
