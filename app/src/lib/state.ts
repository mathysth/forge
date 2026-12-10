import { ref } from 'vue';
import { api, setOpenRoot } from './api';
import type { AppState, NamedWorkflow } from './types';

const state = ref<AppState | null>(null);
const error = ref<string | null>(null);

async function load() {
  try {
    state.value = await api.state();
    setOpenRoot(state.value.root);
    error.value = null;
  } catch (err) {
    error.value = (err as Error).message;
  }
}

// Write answers (save, delete, default) carry the new list of workflows: apply it without a reload.
function applyWorkflows(answer: { default: string | null; workflows: NamedWorkflow[] }) {
  if (!state.value) return;
  state.value.default = answer.default;
  state.value.workflows = answer.workflows;
}

export function useAppState() {
  if (!state.value && !error.value) load();
  return { state, error, reload: load, applyWorkflows };
}
