import { ref } from 'vue';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

export const toasts = ref<Toast[]>([]);
let next = 0;

export function toast(text: string, tone: Toast['tone'] = 'ok') {
  const id = next++;
  toasts.value.push({ id, text, tone });
  setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3500);
}
