<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Bold, Code, FileCode2, Heading2, Heading3, Italic, List, ListOrdered, Quote, Redo2, Undo2 } from 'lucide-vue-next';

const props = defineProps<{ modelValue: string; placeholder?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const editor = useEditor({
  extensions: [StarterKit.configure({ link: false }), Markdown],
  content: props.modelValue,
  contentType: 'markdown',
  onUpdate: ({ editor: e }) => emit('update:modelValue', e.getMarkdown()),
});
watch(() => props.modelValue, (md) => {
  const e = editor.value;
  if (e && md !== e.getMarkdown()) e.commands.setContent(md, { contentType: 'markdown', emitUpdate: false });
});
onBeforeUnmount(() => editor.value?.destroy());

const chain = () => editor.value!.chain().focus();
const TOOLS = [
  { icon: Heading2, title: 'Heading', run: () => chain().toggleHeading({ level: 2 }).run(), on: () => editor.value?.isActive('heading', { level: 2 }) },
  { icon: Heading3, title: 'Small heading', run: () => chain().toggleHeading({ level: 3 }).run(), on: () => editor.value?.isActive('heading', { level: 3 }) },
  { sep: true },
  { icon: Bold, title: 'Bold', run: () => chain().toggleBold().run(), on: () => editor.value?.isActive('bold') },
  { icon: Italic, title: 'Italic', run: () => chain().toggleItalic().run(), on: () => editor.value?.isActive('italic') },
  { icon: Code, title: 'Code in the text', run: () => chain().toggleCode().run(), on: () => editor.value?.isActive('code') },
  { sep: true },
  { icon: List, title: 'Bullet list', run: () => chain().toggleBulletList().run(), on: () => editor.value?.isActive('bulletList') },
  { icon: ListOrdered, title: 'Numbered list', run: () => chain().toggleOrderedList().run(), on: () => editor.value?.isActive('orderedList') },
  { icon: Quote, title: 'Quote', run: () => chain().toggleBlockquote().run(), on: () => editor.value?.isActive('blockquote') },
  { icon: FileCode2, title: 'Code block', run: () => chain().toggleCodeBlock().run(), on: () => editor.value?.isActive('codeBlock') },
  { sep: true },
  { icon: Undo2, title: 'Undo', run: () => chain().undo().run(), on: () => false },
  { icon: Redo2, title: 'Redo', run: () => chain().redo().run(), on: () => false },
];
</script>

<template>
  <div class="md-editor">
    <div class="bar">
      <template v-for="(t, i) in TOOLS" :key="i">
        <span v-if="t.sep" class="sep" />
        <button v-else type="button" :title="t.title" :class="{ on: t.on?.() }" @mousedown.prevent="t.run?.()"><component :is="t.icon" :size="16" /></button>
      </template>
    </div>
    <EditorContent :editor="editor" class="area prose" :data-placeholder="placeholder" />
  </div>
</template>

<style scoped>
.md-editor { border: 1px solid var(--border-strong); border-radius: 10px; background: var(--surface); overflow: hidden; }
.md-editor:focus-within { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-soft); }
.bar { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; flex-wrap: wrap; gap: 2px; padding: 6px 8px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
.bar button { display: grid; place-items: center; width: 30px; height: 30px; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
.bar button:hover { background: var(--hover); color: var(--text); }
.bar button.on { background: var(--primary-soft); color: var(--primary); }
.sep { width: 1px; height: 18px; margin: 0 4px; background: var(--border-strong); }
.area { min-height: 260px; padding: 4px 18px 14px; font-size: 14.5px; }
.area :deep(.ProseMirror) { min-height: 240px; outline: none; }
.area :deep(.ProseMirror pre) { padding: 12px 14px; border-radius: 8px; background: var(--surface-2); font-size: 12.8px; }
.area :deep(.ProseMirror p.is-editor-empty:first-child::before) { content: attr(data-placeholder); float: left; height: 0; color: var(--muted); pointer-events: none; }
</style>
