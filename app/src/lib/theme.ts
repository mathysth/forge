import { ref, watchEffect } from 'vue';

type Theme = 'light' | 'dark';
const theme = ref<Theme>((localStorage.getItem('forge-theme') as Theme) || 'light');
watchEffect(() => {
  document.documentElement.dataset.theme = theme.value;
  localStorage.setItem('forge-theme', theme.value);
});

export function useTheme() {
  return { theme, toggle: () => (theme.value = theme.value === 'light' ? 'dark' : 'light') };
}
