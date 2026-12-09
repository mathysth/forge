import { ref } from 'vue';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

export const pending = ref<ConfirmRequest | null>(null);

export function ask(title: string, message: string, options: { confirm?: string; danger?: boolean } = {}): Promise<boolean> {
  pending.value?.resolve(false);
  return new Promise((resolve) => {
    pending.value = { title, message, confirm: options.confirm ?? 'Confirm', danger: options.danger, resolve };
  });
}

export function answer(ok: boolean) {
  pending.value?.resolve(ok);
  pending.value = null;
}
