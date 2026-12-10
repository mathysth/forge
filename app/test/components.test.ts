import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import StepCard from '../src/components/editor/StepCard.vue';
import Toggle from '../src/components/Toggle.vue';

vi.mock('../src/lib/editor', () => ({ useEditor: () => undefined }));

describe('Toggle', () => {
  it('shows its state and emits the opposite value on click', async () => {
    const toggle = mount(Toggle, { props: { modelValue: true, label: 'Code map' } });
    expect(toggle.attributes('aria-checked')).toBe('true');
    await toggle.trigger('click');
    expect(toggle.emitted('update:modelValue')).toEqual([[false]]);
  });
});

describe('StepCard', () => {
  const card = (step: object) => mount(StepCard, { props: { step: { id: 'verify', skill: 'forge:verify', stop: 'never', ...step }, number: 2, kind: 'check', selected: false, issues: 0 } });

  it('says when a step does not use the code map', () => {
    expect(card({ map: false }).text()).toContain('No code map');
    expect(card({}).text()).not.toContain('No code map');
  });

  it('shows the effort, a stop and a step that needs the running app', () => {
    const text = card({ effort: 'high', stop: 'always', when: 'runtime' }).text();
    expect(text).toContain('high');
    expect(text).toContain('Waits for you');
    expect(text).toContain('Needs the running app');
  });
});
