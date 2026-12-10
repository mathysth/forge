import { describe, expect, it } from 'vitest';
import { afterIndex, autoLayout, bringToFront, isPlace, makeRoom, resolveLayout, sendToBack, setPos, snap } from '../src/lib/layout';
import { toDraft } from '../src/lib/model';

const chain = () => toDraft({
  version: 2,
  steps: [{ id: 'a', skill: 'x' }, { id: 'check', skill: 'v', verdict: true }, { id: 'fix', skill: 'f' }, { id: 'b', skill: 'y' }],
  loops: [{ id: 'l', checks: ['check'], fix: 'fix', max: 2 }],
});

describe('layout', () => {
  it('snaps to the grid and recognises a saved place', () => {
    expect(snap(29)).toBe(20);
    expect(snap(31)).toBe(40);
    expect(isPlace({ x: 1, y: 2 })).toBe(true);
    expect(isPlace({ dx: 1, dy: 2 })).toBe(false);
  });

  it('stacks the main steps and hangs a fix step beside its check', () => {
    const at = autoLayout(chain());
    expect(at.check.y).toBe(at.a.y + 200);
    expect(at.fix.y).toBe(at.check.y);
    expect(at.fix.x).toBeGreaterThan(at.check.x);
    expect(at.b.y).toBe(at.check.y + 200);
  });

  it('keeps saved places and moves only the card that is set', () => {
    const d = chain();
    d.layout = { a: { x: 0, y: 0 } };
    expect(resolveLayout(d).a).toEqual({ x: 0, y: 0, z: 1 });
    setPos(d, 'b', { x: 999 });
    expect(d.layout.b.x).toBe(999);
    expect(d.layout.a).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('brings a card to the front and sends one to the back with z kept at 1 or more', () => {
    const d = chain();
    bringToFront(d, 'a');
    expect(d.layout!.a.z).toBe(2);
    sendToBack(d, 'b');
    expect(Math.min(...Object.values(d.layout!).map((p) => p.z ?? 1))).toBe(1);
    expect(d.layout!.b.z).toBe(1);
    expect(d.layout!.a.z).toBe(3);
  });

  it('pushes the cards below down to make room for an inserted one', () => {
    const d = chain();
    d.layout = resolveLayout(d);
    d.layout.new = { ...d.layout.check };
    d.steps.splice(2, 0, { id: 'new', skill: 'z' });
    makeRoom(d, 'new');
    expect(d.layout.check.y).toBe(d.layout.new.y + 200);
  });

  it('inserts after a check and its fix step', () => {
    const d = chain();
    expect(afterIndex(d, 'check')).toBe(3);
    expect(afterIndex(d, 'a')).toBe(1);
  });
});
