import { ref, watch } from 'vue';
import { api } from './api';
import { toast } from './toast';
import type { ProjectConfig } from './types';

// The project's .forge/config.json (forge's defaults filled in), edited as a draft until saved.
export function useProjectConfig() {
  const config = ref<ProjectConfig | null>(null);
  const options = ref<{ via: Record<string, string[]>; runtime: string[] }>({ via: {}, runtime: [] });
  const defaults = ref<ProjectConfig | null>(null);
  const dirty = ref(false);
  const errors = ref<string[]>([]);
  let saved = '';

  async function load() {
    const answer = await api.config();
    config.value = answer.config;
    options.value = answer.options;
    defaults.value = answer.defaults;
    saved = JSON.stringify(answer.config);
    dirty.value = false;
  }
  const touch = () => (dirty.value = JSON.stringify(config.value) !== saved);

  async function save() {
    if (!config.value) return;
    try {
      config.value = (await api.saveConfig(config.value)).config;
      saved = JSON.stringify(config.value);
      dirty.value = false;
      errors.value = [];
      toast('Saved .forge/config.json');
    } catch (err) {
      const e = err as Error & { errors?: string[] };
      errors.value = e.errors?.length ? e.errors : [e.message];
    }
  }

  watch(config, touch, { deep: true });
  load().catch((err) => (errors.value = [(err as Error).message]));
  return { config, options, defaults, dirty, errors, touch, save, load };
}
