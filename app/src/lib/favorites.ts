import { ref } from 'vue';

const KEY = 'forge-favs';
export const favorites = ref(new Set<string>(JSON.parse(localStorage.getItem(KEY) || '[]')));

export function toggleFavorite(name: string) {
  const next = new Set(favorites.value);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  favorites.value = next;
  localStorage.setItem(KEY, JSON.stringify([...next]));
}
