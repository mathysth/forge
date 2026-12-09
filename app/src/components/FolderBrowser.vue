<script setup lang="ts">
import { ref } from 'vue';
import { ArrowUp, Folder } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { api } from '../lib/api';

const props = defineProps<{ start: string; title?: string }>();
const emit = defineEmits<{ pick: [path: string]; close: [] }>();
type Listing = Awaited<ReturnType<typeof api.dirs>>;
const listing = ref<Listing | null>(null);
const failure = ref('');

async function show(path: string) {
  try {
    listing.value = await api.dirs(path);
    failure.value = '';
  } catch (err) {
    failure.value = (err as Error).message;
    if (path !== '..') show('..');
  }
}
show(props.start || '..');
</script>

<template>
  <Modal :title="title || 'Choose the repository'" @close="emit('close')">
    <p v-if="failure" class="error">{{ failure }}</p>
    <template v-if="listing">
      <div class="where">
        <button class="btn icon sm" title="Parent folder" @click="show(listing.parent)"><ArrowUp :size="16" /></button>
        <code>{{ listing.path }}</code>
      </div>
      <div class="dirs">
        <button v-for="d in listing.dirs" :key="d.name" class="dir" @click="show(`${listing.path}/${d.name}`)">
          <Folder :size="16" /><span>{{ d.name }}</span><span v-if="d.forge" class="badge ok">forge</span>
        </button>
        <p v-if="!listing.dirs.length" class="muted">No sub-folder.</p>
      </div>
      <p class="hint">{{ listing.forge ? 'forge is installed here.' : 'forge is not installed in this folder.' }}</p>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">Cancel</button>
      <button class="btn primary" :disabled="!listing" @click="listing && emit('pick', listing.path)">Use this folder</button>
    </template>
  </Modal>
</template>

<style scoped>
.where { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.where code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dirs { max-height: 50vh; overflow: auto; border: 1px solid var(--border); border-radius: 6px; }
.dir { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 0; background: none; cursor: pointer; text-align: left; }
.dir:hover { background: var(--hover); }
.dir span:nth-child(2) { flex: 1; }
.dirs .muted { padding: 12px; margin: 0; }
</style>
