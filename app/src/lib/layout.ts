// Where each card sits on the editor's map. Saved in the workflow's "layout" field, which the engine
// ignores: the order of the steps stays the order of the steps array, drawn as arrows.
import { indexOfId, loopFixedBy, type Draft } from './model';

export interface Pos { x: number; y: number; z: number }
export const CARD_W = 340;
export const GRID = 20;
const X0 = 640;
const Y0 = 140;
const ROW = 200;
const FIX_DX = CARD_W + 200;

export const snap = (n: number) => Math.round(n / GRID) * GRID;

// The first editor saved offsets ({ dx, dy }) instead of places: those are ignored.
export const isPlace = (p: unknown): p is { x: number; y: number; z?: number } =>
  !!p && Number.isFinite((p as Pos).x) && Number.isFinite((p as Pos).y);

// The steps that run one after the other; a fix step hangs beside the checks it repairs.
export const mainSteps = (d: Draft) => d.steps.filter((s) => !loopFixedBy(d, s.id));

// Positions for every step: the saved ones, and for steps without one, a place below the previous
// step (or beside its check for a fix step).
export function resolveLayout(d: Draft, saved = d.layout ?? {}): Record<string, Pos> {
  const out: Record<string, Pos> = {};
  let last: Pos | null = null;
  for (const s of d.steps) {
    const own = isPlace(saved[s.id]) ? saved[s.id] : null;
    const loop = loopFixedBy(d, s.id);
    if (own) out[s.id] = { x: own.x, y: own.y, z: own.z ?? 1 };
    else if (loop) {
      const anchor = out[loop.checks[loop.checks.length - 1]] ?? last ?? { x: X0, y: Y0, z: 1 };
      out[s.id] = { x: anchor.x + FIX_DX, y: anchor.y, z: 1 };
    } else out[s.id] = last ? { x: last.x, y: last.y + ROW, z: 1 } : { x: X0, y: Y0, z: 1 };
    if (!loop) last = out[s.id];
  }
  return out;
}

export const autoLayout = (d: Draft) => resolveLayout(d, {});

// Every edit writes the positions of all the cards, so that moving one never moves the others.
export function setPos(d: Draft, id: string, patch: Partial<Pos>) {
  const all = resolveLayout(d);
  d.layout = Object.fromEntries(Object.entries(all).map(([k, p]) => [k, k === id ? { ...p, ...patch } : p]));
}

// A step inserted between two others: push the cards below it down to make room.
export function makeRoom(d: Draft, id: string) {
  if (!d.layout) return;
  const all = resolveLayout(d);
  const at = all[id];
  const others = Object.entries(all).filter(([k]) => k !== id);
  if (!others.some(([, p]) => Math.abs(p.y - at.y) < ROW && Math.abs(p.x - at.x) < CARD_W)) return;
  d.layout = Object.fromEntries(Object.entries(all).map(([k, p]) => [k, k !== id && p.y >= at.y ? { ...p, y: p.y + ROW } : p]));
}

export function bringToFront(d: Draft, id: string) {
  const all = resolveLayout(d);
  setPos(d, id, { z: Math.max(...Object.values(all).map((p) => p.z)) + 1 });
}

export function sendToBack(d: Draft, id: string) {
  const all = resolveLayout(d);
  const min = Math.min(...Object.values(all).map((p) => p.z));
  all[id].z = min - 1;
  const shift = Math.max(0, 1 - all[id].z);
  d.layout = Object.fromEntries(Object.entries(all).map(([k, p]) => [k, { ...p, z: p.z + shift }]));
}

export const afterIndex = (d: Draft, id: string) => {
  const i = indexOfId(d, id);
  return i + 1 < d.steps.length && loopFixedBy(d, d.steps[i + 1].id)?.checks.includes(id) ? i + 2 : i + 1;
};
