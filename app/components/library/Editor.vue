<script setup lang="ts">
import {
  Bold, Code, Columns3, Heading2, Heading3, Italic, Link2, List, ListChecks, ListOrdered, Minus, Pilcrow, Quote, Redo2, Rows3, Strikethrough, Table2, Trash2, Undo2,
} from 'lucide-vue-next'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from 'tiptap-markdown'

/*
 * The document editor. Markdown in, Markdown out: it's what Sopee stores, diffs, exports and
 * writes back to linked tools, so the toolbar only offers what Markdown keeps (headings, lists,
 * checklists, tables, quotes and callouts, links, code). Headings 2 and 3 become sections.
 */
const { markdown, readonly = false } = defineProps<{ markdown: string; readonly?: boolean }>()
const emit = defineEmits<{ change: [markdown: string] }>()

const editor = useEditor({
  content: markdown,
  editable: !readonly,
  extensions: [
    StarterKit.configure({ heading: { levels: [2, 3, 4] }, underline: false, link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    Markdown.configure({ html: false, tightLists: true, linkify: true, transformPastedText: true }),
  ],
  editorProps: { attributes: { class: 'sp-prose', 'aria-label': 'Document text', role: 'textbox', 'aria-multiline': 'true' } },
  onUpdate: ({ editor: e }) => emit('change', (e.storage as unknown as { markdown: { getMarkdown(): string } }).markdown.getMarkdown()),
})
onBeforeUnmount(() => editor.value?.destroy())
watch(() => readonly, (r) => editor.value?.setEditable(!r))

const linkOpen = ref(false)
const linkUrl = ref('')
function openLink() {
  linkUrl.value = (editor.value?.getAttributes('link').href as string | undefined) ?? 'https://'
  linkOpen.value = true
  nextTick(() => document.getElementById('editor-link')?.focus())
}
function applyLink() {
  const url = linkUrl.value.trim()
  const chain = editor.value!.chain().focus().extendMarkRange('link')
  if (!url || url === 'https://') chain.unsetLink().run()
  else if (/^(https?:\/\/|mailto:)/i.test(url)) chain.setLink({ href: url }).run()
  linkOpen.value = false
}

const inTable = computed(() => !!editor.value?.isActive('table'))
const block = computed(() => (editor.value?.isActive('heading', { level: 2 }) ? 'h2' : editor.value?.isActive('heading', { level: 3 }) ? 'h3' : 'p'))
const tool = 'sp-btn sp-btn-ghost sp-btn-sm sp-btn-icon data-[on=true]:bg-surface-hover data-[on=true]:text-ink-1'
const sep = 'mx-1 h-4 w-px shrink-0 bg-line'
</script>

<template>
  <div class="flex min-h-0 flex-col">
    <div v-if="editor && !readonly" class="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 border-b-[0.5px] border-line-soft bg-surface-card px-3 py-1.5" role="toolbar" aria-label="Formatting">
      <button type="button" :class="tool" :data-on="block === 'p'" aria-label="Paragraph" title="Paragraph" @click="editor.chain().focus().setParagraph().run()"><Pilcrow aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="block === 'h2'" aria-label="Section heading" title="Section heading" @click="editor.chain().focus().toggleHeading({ level: 2 }).run()"><Heading2 aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="block === 'h3'" aria-label="Subsection heading" title="Subsection heading" @click="editor.chain().focus().toggleHeading({ level: 3 }).run()"><Heading3 aria-hidden="true" /></button>
      <span :class="sep" />
      <button type="button" :class="tool" :data-on="editor.isActive('bold')" aria-label="Bold" title="Bold" @click="editor.chain().focus().toggleBold().run()"><Bold aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('italic')" aria-label="Italic" title="Italic" @click="editor.chain().focus().toggleItalic().run()"><Italic aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('strike')" aria-label="Strikethrough" title="Strikethrough" @click="editor.chain().focus().toggleStrike().run()"><Strikethrough aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('code')" aria-label="Code" title="Code" @click="editor.chain().focus().toggleCode().run()"><Code aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('link')" aria-label="Link" title="Link" @click="openLink"><Link2 aria-hidden="true" /></button>
      <span :class="sep" />
      <button type="button" :class="tool" :data-on="editor.isActive('bulletList')" aria-label="Bulleted list" title="Bulleted list" @click="editor.chain().focus().toggleBulletList().run()"><List aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('orderedList')" aria-label="Numbered steps" title="Numbered steps" @click="editor.chain().focus().toggleOrderedList().run()"><ListOrdered aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('taskList')" aria-label="Checklist" title="Checklist" @click="editor.chain().focus().toggleTaskList().run()"><ListChecks aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="editor.isActive('blockquote')" aria-label="Quote or callout" title="Quote or callout. Start it with [!WARNING] or [!NOTE] for a callout." @click="editor.chain().focus().toggleBlockquote().run()"><Quote aria-hidden="true" /></button>
      <button type="button" :class="tool" aria-label="Divider" title="Divider" @click="editor.chain().focus().setHorizontalRule().run()"><Minus aria-hidden="true" /></button>
      <button type="button" :class="tool" :data-on="inTable" aria-label="Insert table" title="Insert table" @click="editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()"><Table2 aria-hidden="true" /></button>
      <template v-if="inTable">
        <span :class="sep" />
        <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" title="Add a row below" @click="editor.chain().focus().addRowAfter().run()"><Rows3 aria-hidden="true" /> Row</button>
        <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" title="Add a column to the right" @click="editor.chain().focus().addColumnAfter().run()"><Columns3 aria-hidden="true" /> Column</button>
        <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" title="Delete this row" @click="editor.chain().focus().deleteRow().run()">Delete row</button>
        <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" title="Delete this column" @click="editor.chain().focus().deleteColumn().run()">Delete column</button>
        <button type="button" :class="tool" aria-label="Delete table" title="Delete table" @click="editor.chain().focus().deleteTable().run()"><Trash2 aria-hidden="true" /></button>
      </template>
      <span class="grow" />
      <button type="button" :class="tool" aria-label="Undo" title="Undo" :disabled="!editor.can().undo()" @click="editor.chain().focus().undo().run()"><Undo2 aria-hidden="true" /></button>
      <button type="button" :class="tool" aria-label="Redo" title="Redo" :disabled="!editor.can().redo()" @click="editor.chain().focus().redo().run()"><Redo2 aria-hidden="true" /></button>
    </div>
    <form v-if="linkOpen" class="flex items-center gap-2 border-b-[0.5px] border-line-soft bg-surface-well/60 px-3 py-2" @submit.prevent="applyLink">
      <label for="editor-link" class="text-[12px] font-medium text-ink-2">Link</label>
      <input id="editor-link" v-model="linkUrl" class="sp-field h-7 max-w-md flex-1 text-[12.5px]" placeholder="https://" @keydown.esc.prevent="linkOpen = false">
      <UiButton size="sm" type="submit">Apply</UiButton>
      <UiButton size="sm" variant="ghost" type="button" @click="linkOpen = false">Cancel</UiButton>
    </form>
    <div class="sp-editor px-6 py-5 sm:px-10 sm:py-8">
      <EditorContent :editor="editor" />
    </div>
  </div>
</template>
