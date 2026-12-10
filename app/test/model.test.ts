import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addFixStep, argParts, argsExample, clean, connect, defaultArgs, duplicateStep, insertStep, kindOf, moveStep, newRule, placeholders, removePlaceholder, removeStep, renameStep, toDraft, uniqueId } from '../src/lib/model';
import type { Workflow } from '../src/lib/types';

const TEMPLATES = join(__dirname, '..', '..', 'plugin', 'templates', 'workflows');
const draftOf = (steps: Workflow['steps'], loops: Workflow['loops'] = []) => toDraft({ version: 2, steps, loops });

describe('toDraft and clean', () => {
  it.each(readdirSync(TEMPLATES).filter((f) => f.endsWith('.json')))('keeps every field of the %s template through a load and a save', (file) => {
    const template = JSON.parse(readFileSync(join(TEMPLATES, file), 'utf8')) as Workflow;
    expect(clean(toDraft(template))).toEqual(template);
  });

  it('keeps a step with the code map turned off', () => {
    const saved = clean(draftOf([{ id: 'a', skill: 'x', map: false }, { id: 'b', skill: 'y', map: true }]));
    expect(saved.steps[0].map).toBe(false);
    expect(saved.steps[1]).not.toHaveProperty('map');
  });

  it('keeps a workflow that starts from a description or a merge request, and leaves out the ticket default', () => {
    expect(clean(toDraft({ version: 2, input: 'text', steps: [] })).input).toBe('text');
    expect(clean(toDraft({ version: 2, input: 'merge-request', steps: [] })).input).toBe('merge-request');
    expect(clean(toDraft({ version: 2, input: 'ticket', steps: [] }))).not.toHaveProperty('input');
  });

  it('drops empty fields and defaults, and fills context and stop', () => {
    const saved = clean({ ...draftOf([{ id: 'a', skill: 'x', when: 'always', notes: '  ', outputs: [' ', 'plan.md '], rules: [{ if: ' ', then: 'stop' }] }]), notes: ' ', path: ' ../back ' });
    expect(saved).toEqual({ version: 2, path: '../back', steps: [{ id: 'a', skill: 'x', context: 'main', stop: 'never', outputs: ['plan.md'] }] });
  });

  it('saves a switch rule with ask on by default and a stop rule without workflow', () => {
    const saved = clean(draftOf([{ id: 'a', skill: 'x', rules: [{ if: 'backend', then: 'switch', workflow: 'dev' }, { if: 'odd', then: 'stop', workflow: 'dev' }] }]));
    expect(saved.steps[0].rules).toEqual([{ if: 'backend', then: 'switch', workflow: 'dev', ask: true }, { if: 'odd', then: 'stop' }]);
  });

  it('rounds positions, keeps z only above 1, and ignores old offsets', () => {
    const d = draftOf([{ id: 'a', skill: 'x' }, { id: 'b', skill: 'y' }, { id: 'c', skill: 'z' }]);
    d.layout = { a: { x: 10.4, y: 20.6, z: 1 }, b: { x: 1, y: 2, z: 3 }, c: { dx: 5, dy: 5 } as never };
    expect(clean(d).layout).toEqual({ a: { x: 10, y: 21 }, b: { x: 1, y: 2, z: 3 } });
  });

  it('does not share objects with the workflow it was made from', () => {
    const source: Workflow = { version: 2, steps: [{ id: 'a', skill: 'x' }] };
    toDraft(source).steps[0].id = 'changed';
    expect(source.steps[0].id).toBe('a');
  });
});

describe('placeholders', () => {
  it('names what a step receives after what the workflow starts from', () => {
    const label = (input: 'ticket' | 'merge-request' | 'text') => placeholders(input, 'dev', '/p').find((p) => p.key === 'input')!.label;
    expect(label('ticket')).toBe('Ticket');
    expect(label('merge-request')).toBe('Merge request');
    expect(label('text')).toBe('Description, then the ticket');
  });

  it('splits, removes and shows placeholders in arguments', () => {
    expect(argParts('draft {run_dir} {input}')).toEqual([{ text: 'draft' }, { key: 'run_dir', index: 0 }, { key: 'input', index: 1 }]);
    expect(removePlaceholder('{run_dir} {failed_reports}', 1)).toBe('{run_dir}');
    expect(argsExample('{input} {unknown}', placeholders('ticket', 'dev', '/p'))).toBe('1794 {unknown}');
  });

  it('guesses the arguments a skill takes', () => {
    expect(defaultArgs('forge:intake')).toBe('{ticket_ref} {run_dir}');
    expect(defaultArgs('forge:fix')).toBe('{run_dir} {failed_reports}');
    expect(defaultArgs('forge:verify')).toBe('{run_dir}');
    expect(defaultArgs('retours')).toBe('{input}');
    expect(defaultArgs('mattpocock-skills:code-review')).toBe('{base}');
    expect(defaultArgs('something')).toBe('');
  });
});

describe('editing steps', () => {
  it('gives each new step a unique id that starts with a letter', () => {
    const d = draftOf([{ id: 'verify', skill: 'forge:verify' }]);
    expect(uniqueId(d, 'forge:verify')).toBe('verify-2');
    expect(uniqueId(d, '9lives')).toBe('s-9lives');
    expect(uniqueId(d, '')).toBe('step');
  });

  it('adds a judging skill as a check in a fresh agent and a fixing one in the session', () => {
    const d = draftOf([]);
    const review = insertStep(d, 0, 'code-review', []);
    const fix = insertStep(d, 1, 'forge:fix', []);
    expect([review.context, review.verdict]).toEqual(['fresh', true]);
    expect([fix.context, fix.verdict]).toEqual(['main', false]);
  });

  it('ties a check to a fix step, keeps the fix right after its last check, and names the kinds', () => {
    const d = draftOf([{ id: 'check', skill: 'forge:verify', verdict: true }, { id: 'report', skill: 'forge:report' }]);
    const fix = addFixStep(d, 'check', 'forge:fix');
    expect(d.steps.map((s) => s.id)).toEqual(['check', 'fix', 'report']);
    expect(d.loops).toEqual([{ id: 'retry-fix', checks: ['check'], fix: 'fix', max: 2 }]);
    expect(fix.args).toBe('{run_dir} {failed_reports}');
    expect(d.steps.map((s) => kindOf(d, s))).toEqual(['check', 'fix', 'work']);
    moveStep(d, 1, 3);
    expect(d.steps.map((s) => s.id)).toEqual(['check', 'fix', 'report']);
  });

  it('removes a loop with its fix step or its last check', () => {
    const d = draftOf([{ id: 'check', skill: 'v', verdict: true }, { id: 'fix', skill: 'f' }], [{ id: 'l', checks: ['check'], fix: 'fix', max: 2 }]);
    removeStep(d, 0);
    expect(d.loops).toEqual([]);
  });

  it('disconnects a check when it is tied to no fix', () => {
    const d = draftOf([{ id: 'check', skill: 'v', verdict: true }, { id: 'fix', skill: 'f' }], [{ id: 'l', checks: ['check'], fix: 'fix', max: 2 }]);
    connect(d, 'check', '');
    expect(d.loops).toEqual([]);
  });

  it('renames a step in its loops and layout, and duplicates it beside itself', () => {
    const d = draftOf([{ id: 'check', skill: 'v', verdict: true }, { id: 'fix', skill: 'f' }], [{ id: 'l', checks: ['check'], fix: 'fix', max: 2 }]);
    d.layout = { check: { x: 0, y: 0 } };
    renameStep(d, d.steps[0], 'verify');
    expect(d.loops[0].checks).toEqual(['verify']);
    expect(d.layout).toEqual({ verify: { x: 0, y: 0 } });
    const copy = duplicateStep(d, 0);
    expect(copy.id).toBe('verify-2');
    expect(d.layout['verify-2']).toEqual({ x: 40, y: 40 });
  });

  it('proposes a switch to another workflow when there is one, else a stop', () => {
    expect(newRule(['dev'])).toEqual({ if: '', then: 'switch', workflow: 'dev', ask: true });
    expect(newRule([])).toEqual({ if: '', then: 'stop' });
  });
});
