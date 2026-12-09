<script setup lang="ts">
import { ref } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import Modal from './Modal.vue';
import FolderBrowser from './FolderBrowser.vue';
import { api } from '../lib/api';
import { toast } from '../lib/toast';
import type { Workflow } from '../lib/types';

const props = defineProps<{ name: string; workflow: Workflow; folders: string[] }>();
const emit = defineEmits<{ close: [] }>();
const folder = ref(props.folders[0] || '');
const target = ref(props.name);
const browsing = ref(false);
const failure = ref('');
const confirmOverwrite = ref(false);

async function copy() {
  try {
    const answer = await api.copy(folder.value.trim(), target.value.trim(), props.workflow, confirmOverwrite.value);
    toast(answer.warnings.length ? `Copied to ${folder.value}, but there: ${answer.warnings.join('; ')}` : `${target.value} copied to ${folder.value}`);
    emit('close');
  } catch (err) {
    const message = (err as Error).message;
    if (message.includes('already has a workflow')) confirmOverwrite.value = true;
    failure.value = message;
  }
}
</script>

<template>
  <Modal :title="`Copy ${name} to another project`" @close="emit('close')">
    <div class="field">
      <label for="copy-folder">Folder of the project</label>
      <div class="row">
        <input id="copy-folder" v-model="folder" class="input mono" list="copy-folders" placeholder="/home/me/backend" />
        <button class="btn" @click="browsing = true"><FolderOpen :size="16" />Browse</button>
      </div>
      <datalist id="copy-folders"><option v-for="f in folders" :key="f" :value="f" /></datalist>
    </div>
    <div class="field">
      <label for="copy-name">Name there</label>
      <input id="copy-name" v-model="target" class="input mono" />
      <span class="hint">forge must be installed there. The copy is what you see now, unsaved changes included.</span>
    </div>
    <p v-if="failure" class="error">{{ failure }}{{ confirmOverwrite ? ' Copy again to replace it.' : '' }}</p>
    <template #footer>
      <button class="btn" @click="emit('close')">Cancel</button>
      <button class="btn primary" :disabled="!folder.trim() || !target.trim()" @click="copy">{{ confirmOverwrite ? 'Replace it' : 'Copy' }}</button>
    </template>
    <FolderBrowser v-if="browsing" :start="folder || '..'" @pick="(p) => ((folder = p), (browsing = false))" @close="browsing = false" />
  </Modal>
</template>

<style scoped>
.row { display: flex; gap: 8px; }
</style>
