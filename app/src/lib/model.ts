// Editing a workflow: the same rules as the previous editor (ui/index.html), on a reactive draft.
// The server stays the judge: every change is validated through /api/validate.
import { isPlace } from './layout';
import type { InputValue, Loop, Skill, Step, StepRule, Workflow } from './types';

export interface Draft {
  version: number;
  name: string;
  description: string;
  input: InputValue;
  path: string;
  notes: string;
  steps: Step[];
  loops: Loop[];
  layout?: Record<string, { x: number; y: number; z?: number }>;
}

export function toDraft(source: Partial<Workflow>): Draft {
  const copy = JSON.parse(JSON.stringify(source)) as Partial<Workflow>;
  return {
    version: 2,
    name: copy.name || '',
    description: copy.description || '',
    input: copy.input || 'ticket',
    path: copy.path || '',
    notes: copy.notes || '',
    steps: copy.steps || [],
    loops: copy.loops || [],
    layout: copy.layout,
  };
}

// What is written to .forge/workflows/<name>.json: defaults left out, empty fields dropped.
export function clean(d: Draft): Workflow {
  const out: Workflow = { version: 2, steps: [] };
  if (d.name) out.name = d.name;
  if (d.input !== 'ticket') out.input = d.input;
  if (d.description) out.description = d.description;
  if (d.notes.trim()) out.notes = d.notes;
  if (d.path.trim()) out.path = d.path.trim();
  out.steps = d.steps.map((s) => {
    const step: Step = { id: s.id, skill: s.skill };
    if (s.args) step.args = s.args;
    step.context = s.context || 'main';
    step.stop = s.stop || 'never';
    if (s.verdict) step.verdict = true;
    if (s.when && s.when !== 'always') step.when = s.when;
    if (s.map === false) step.map = false;
    if (s.agent) step.agent = s.agent;
    if (s.model) step.model = s.model;
    if (s.effort) step.effort = s.effort;
    if (s.notes?.trim()) step.notes = s.notes;
    const rules = (s.rules || []).filter((r) => r.if?.trim()).map((r): StepRule => (r.then === 'switch' ? { if: r.if, then: 'switch', workflow: r.workflow, ask: r.ask !== false } : { if: r.if, then: 'stop' }));
    if (rules.length) step.rules = rules;
    const outputs = (s.outputs || []).map((x) => x.trim()).filter(Boolean);
    if (outputs.length) step.outputs = outputs;
    return step;
  });
  if (d.loops.length) out.loops = d.loops.map((l) => ({ id: l.id, checks: l.checks, fix: l.fix, max: Number(l.max) }));
  const layout = Object.fromEntries(d.steps.filter((s) => isPlace(d.layout?.[s.id])).map((s) => {
    const p = d.layout![s.id];
    return [s.id, { x: Math.round(p.x), y: Math.round(p.y), ...(p.z && p.z !== 1 ? { z: p.z } : {}) }];
  }));
  if (Object.keys(layout).length) out.layout = layout;
  return out;
}

// ---------------------------------------------------------------------------------------------
// What the skill receives: the placeholders forge fills in at every run
// ---------------------------------------------------------------------------------------------

export interface Placeholder {
  key: string;
  label: string;
  help: string;
  example: string;
}

export function placeholders(input: InputValue, workflowName: string, root: string): Placeholder[] {
  const mr = input === 'merge-request';
  const text = input === 'text';
  const id = mr ? 'mr-2345' : text ? 'new-export-stays-as-csv' : '1794';
  const runDir = `.forge/runs/${id}/${workflowName || 'workflow'}`;
  const textHelp = 'The description you gave /forge:run, then the ticket once a step created it.';
  return [
    { key: 'input', label: mr ? 'Merge request' : text ? 'Description, then the ticket' : 'Ticket', example: mr ? '!2345' : text ? 'Export stays as CSV' : '1794', help: mr ? 'Exactly what you gave /forge:run, !123 or a link. For skills that take a merge request.' : text ? textHelp : 'Exactly what you gave /forge:run, number or link. For skills that take a ticket, like /ticket.' },
    { key: 'failed_reports', label: 'What the checks found', example: `${runDir}/reports/verify.1.md`, help: 'The report of each check that failed this round. Give it to the step that fixes.' },
    { key: 'ticket_ref', label: mr ? 'Merge request' : 'Ticket', example: mr ? '!2345' : '1794', help: 'Exactly what you gave /forge:run.' },
    { key: 'ticket_id', label: mr ? 'Run id' : 'Ticket number', example: id, help: mr ? 'mr- followed by the merge request number. Rarely needed.' : 'Only the number, even if you gave a link.' },
    { key: 'run_dir', label: 'Run folder', example: runDir, help: "Where this run keeps the ticket, the plan and each step's report. forge skills work there." },
    { key: 'base', label: 'Base branch', example: 'develop', help: 'The branch the work starts from (develop, or the one given with --base). For reviews that compare against it.' },
    { key: 'project_root', label: 'Project folder', example: root || '.', help: 'Full path of the project. Rarely needed.' },
  ];
}

export type ArgPart = { text: string } | { key: string; index: number };

export function argParts(args: string | undefined): ArgPart[] {
  let index = 0;
  return String(args || '').split(/(\{\w+\})/).filter((x) => x.trim()).map((part) => {
    const key = part.match(/^\{(\w+)\}$/)?.[1];
    return key ? { key, index: index++ } : { text: part.trim() };
  });
}

export function removePlaceholder(args: string | undefined, n: number): string {
  let k = 0;
  return String(args || '').replace(/\{\w+\}/g, (m) => (k++ === n ? '' : m)).replace(/\s+/g, ' ').trim();
}

export function argsExample(args: string | undefined, list: Placeholder[]): string {
  return String(args || '').replace(/\{(\w+)\}/g, (m, k) => list.find((p) => p.key === k)?.example ?? m);
}

export function defaultArgs(skill: string): string {
  const n = skill.toLowerCase();
  if (n === 'forge:intake') return '{ticket_ref} {run_dir}';
  if (n === 'forge:fix') return '{run_dir} {failed_reports}';
  if (n.startsWith('forge:')) return '{run_dir}';
  if (/ticket|conformit|complian|test-front|recette|retours|feedback/.test(n)) return '{input}';
  if (/review/.test(n)) return '{base}';
  return '';
}

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------

export type StepKind = 'work' | 'fresh' | 'check' | 'fix';

export const indexOfId = (d: Draft, id: string) => d.steps.findIndex((s) => s.id === id);
export const loopFixedBy = (d: Draft, id: string) => d.loops.find((l) => l.fix === id && l.checks.some((c) => indexOfId(d, c) >= 0));
export const loopOfCheck = (d: Draft, id: string) => d.loops.find((l) => l.checks.includes(id));

export function kindOf(d: Draft, s: Step): StepKind {
  if (loopFixedBy(d, s.id)) return 'fix';
  if (s.verdict) return 'check';
  if (s.context === 'fresh') return 'fresh';
  return 'work';
}

export function uniqueId(d: Draft, base: string): string {
  let id = (base || 'step').toLowerCase().replace(/^.*:/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'step';
  if (!/^[a-z]/.test(id)) id = `s-${id}`;
  let candidate = id;
  for (let i = 2; d.steps.some((s) => s.id === candidate); i++) candidate = `${id}-${i}`;
  return candidate;
}

// A skill that judges (review, verify, test…) becomes a check in a fresh agent; one that does the work
// stays in the session.
function guess(skill: string, skills: Skill[]): Pick<Step, 'context' | 'verdict'> {
  const description = skills.find((x) => x.name === skill)?.description || '';
  const fixing = /fix|retours|feedback|address|implement|ticket/.test(skill.toLowerCase());
  const judging = !fixing && /review|verify|check|test|evaluat|complian|conformit|audit|design/.test(`${skill} ${description}`.toLowerCase());
  return { context: judging ? 'fresh' : 'main', verdict: judging };
}

export function insertStep(d: Draft, at: number, skill: string, skills: Skill[]): Step {
  const step: Step = { id: uniqueId(d, skill), skill, args: defaultArgs(skill), stop: 'never', when: 'always', ...guess(skill, skills) };
  d.steps.splice(at, 0, step);
  normalize(d);
  return step;
}

export function moveStep(d: Draft, from: number, at: number) {
  if (at === from || at === from + 1) return;
  const [step] = d.steps.splice(from, 1);
  d.steps.splice(at > from ? at - 1 : at, 0, step);
  normalize(d);
}

export function removeStep(d: Draft, i: number) {
  const id = d.steps[i].id;
  d.steps.splice(i, 1);
  d.loops.forEach((l) => (l.checks = l.checks.filter((c) => c !== id)));
  d.loops = d.loops.filter((l) => l.fix !== id && l.checks.length);
  if (d.layout) delete d.layout[id];
}

export function duplicateStep(d: Draft, i: number): Step {
  const copy: Step = { ...JSON.parse(JSON.stringify(d.steps[i])), id: uniqueId(d, d.steps[i].id) };
  d.steps.splice(i + 1, 0, copy);
  const from = d.layout?.[d.steps[i].id];
  if (from) d.layout![copy.id] = { ...from, x: from.x + 40, y: from.y + 40 };
  normalize(d);
  return copy;
}

export function renameStep(d: Draft, step: Step, newId: string) {
  const old = step.id;
  step.id = newId;
  if (d.layout?.[old]) {
    d.layout[newId] = d.layout[old];
    delete d.layout[old];
  }
  d.loops.forEach((l) => {
    l.checks = l.checks.map((c) => (c === old ? newId : c));
    if (l.fix === old) l.fix = newId;
  });
}

// ---------------------------------------------------------------------------------------------
// Retry loops: a check that fails sends its report to a fix step, then runs again
// ---------------------------------------------------------------------------------------------

export function connect(d: Draft, checkId: string, fixId: string) {
  d.loops.forEach((l) => (l.checks = l.checks.filter((c) => c !== checkId)));
  if (fixId) {
    let loop = d.loops.find((x) => x.fix === fixId);
    if (!loop) {
      let id = `retry-${fixId}`;
      for (let n = 2; d.loops.some((x) => x.id === id); n++) id = `retry-${fixId}-${n}`;
      loop = { id, checks: [], fix: fixId, max: 2 };
      d.loops.push(loop);
    }
    loop.checks.push(checkId);
    loop.checks.sort((a, b) => indexOfId(d, a) - indexOfId(d, b));
  }
  d.loops = d.loops.filter((l) => l.checks.length);
  normalize(d);
}

export function addFixStep(d: Draft, checkId: string, skill: string): Step {
  const step: Step = { id: uniqueId(d, skill), skill, args: skill === 'forge:fix' ? '{run_dir} {failed_reports}' : '{failed_reports}', context: 'fresh', stop: 'never', when: 'always' };
  d.steps.splice(indexOfId(d, checkId) + 1, 0, step);
  connect(d, checkId, step.id);
  return step;
}

// A fix step lives right after the last check of its loop: that is where the engine runs it, and
// where the editor draws it, as a branch on the side.
export function normalize(d: Draft) {
  for (const loop of d.loops) {
    const anchor = Math.max(-1, ...loop.checks.map((c) => indexOfId(d, c)));
    const at = indexOfId(d, loop.fix);
    if (at < 0 || anchor < 0 || at === anchor + 1) continue;
    const [step] = d.steps.splice(at, 1);
    d.steps.splice(Math.max(-1, ...loop.checks.map((c) => indexOfId(d, c))) + 1, 0, step);
  }
}

// ---------------------------------------------------------------------------------------------
// Special cases
// ---------------------------------------------------------------------------------------------

export function newRule(otherWorkflows: string[]): StepRule {
  return otherWorkflows[0] ? { if: '', then: 'switch', workflow: otherWorkflows[0], ask: true } : { if: '', then: 'stop' };
}

// Validation errors name the step as "steps[2] (verify)" or "step verify": the step a message is about.
export function errorsOf(errors: string[], id: string): string[] {
  return errors.filter((e) => e.includes(`(${id})`) || e.startsWith(`step ${id}:`));
}
