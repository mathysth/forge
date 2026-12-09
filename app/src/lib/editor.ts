// The state of the workflow open in the editor, shared by the page and its panels.
import { computed, inject, provide, ref, type InjectionKey, type Ref } from 'vue';
import { api } from './api';
import { clean, normalize, placeholders, toDraft, type Draft } from './model';
import type { AppState, Workflow } from './types';

export function createEditor(state: Ref<AppState | null>) {
  const draft = ref<Draft>(toDraft({ steps: [], loops: [] }));
  const fileName = ref('');
  const current = ref<string | null>(null);
  const errors = ref<string[]>([]);
  const dirty = ref(false);
  const selected = ref<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function validate() {
    try {
      errors.value = (await api.validate(clean(draft.value), fileName.value || 'workflow')).errors;
    } catch (err) {
      errors.value = [(err as Error).message];
    }
  }

  function changed() {
    dirty.value = true;
    normalize(draft.value);
    clearTimeout(timer);
    timer = setTimeout(validate, 250);
  }

  function open(workflow: Partial<Workflow>, name: string, saved: boolean) {
    draft.value = toDraft(workflow);
    fileName.value = name;
    current.value = saved ? name : null;
    selected.value = null;
    dirty.value = !saved;
    validate();
  }

  const otherWorkflows = computed(() => (state.value?.workflows ?? []).map((w) => w.name).filter((n) => n !== current.value && n !== fileName.value));
  const folderOf = (name?: string) => state.value?.workflows.find((w) => w.name === name)?.workflow.path?.trim() || '';
  const placeholderList = computed(() => placeholders(draft.value.input, fileName.value, state.value?.root ?? ''));
  const skills = computed(() => state.value?.skills ?? []);

  // The forge template this workflow was made from, when it has changed since.
  const templateUpdate = computed(() => {
    const preset = state.value?.presets.find((p) => p.name === draft.value.name);
    if (!preset) return null;
    const fresh = clean(toDraft(preset.workflow));
    const mine = clean(draft.value);
    return JSON.stringify([fresh.steps, fresh.loops]) === JSON.stringify([mine.steps, mine.loops]) ? null : preset;
  });
  function applyTemplate(id: string) {
    const preset = state.value?.presets.find((p) => p.id === id);
    if (!preset) return;
    const fresh = toDraft(preset.workflow);
    draft.value.steps = fresh.steps;
    draft.value.loops = fresh.loops;
    selected.value = null;
    changed();
  }

  return { draft, fileName, current, errors, dirty, selected, changed, validate, open, otherWorkflows, folderOf, placeholderList, skills, state, templateUpdate, applyTemplate };
}

export type Editor = ReturnType<typeof createEditor>;
const KEY: InjectionKey<Editor> = Symbol('editor');
export const provideEditor = (editor: Editor) => provide(KEY, editor);
export const useEditor = () => inject(KEY)!;
