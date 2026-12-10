<script setup lang="ts">
import { Bold, Italic, List, ListOrdered, Redo2, Undo2 } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from 'tiptap-markdown'

const open = defineModel<boolean>('open', { default: false })
const { markdown, heading, effectiveOn = null } = defineProps<{ markdown: string; heading: string; effectiveOn?: string | null }>()
const emit = defineEmits<{ save: [markdown: string, effectiveOn: string | null] }>()
const takesEffect = ref<string | null>(effectiveOn)

const editor = useEditor({
  content: markdown,
  extensions: [StarterKit.configure({ heading: false, codeBlock: false }), Markdown.configure({ html: false, tightLists: true })],
  editorProps: { attributes: { class: 'sp-prose min-h-48 outline-none', 'aria-label': 'Proposed section text' } },
})

watch(open, (v) => {
  if (!v) return
  editor.value?.commands.setContent(markdown)
  takesEffect.value = effectiveOn
})

function save() {
  const md: string = (editor.value?.storage as unknown as { markdown: { getMarkdown(): string } }).markdown.getMarkdown()
  emit('save', md.trim(), takesEffect.value)
  open.value = false
}

onBeforeUnmount(() => editor.value?.destroy())

const tool = 'sp-btn sp-btn-ghost sp-btn-sm sp-btn-icon data-[on=true]:bg-surface-hover data-[on=true]:text-ink-1'
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[min(720px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row">
          <DialogTitle class="text-[15px] font-medium text-ink-1">Edit draft</DialogTitle>
          <DialogDescription class="text-[12px] text-ink-4">{{ heading }}. Your edit replaces the AI draft and is recorded in the audit log.</DialogDescription>
        </div>
        <div v-if="editor" class="flex items-center gap-0.5 border-b-[0.5px] border-line-soft px-3 py-1.5" role="toolbar" aria-label="Formatting">
          <button type="button" :class="tool" :data-on="editor.isActive('bold')" aria-label="Bold" @click="editor.chain().focus().toggleBold().run()"><Bold aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('italic')" aria-label="Italic" @click="editor.chain().focus().toggleItalic().run()"><Italic aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('bulletList')" aria-label="Bulleted list" @click="editor.chain().focus().toggleBulletList().run()"><List aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('orderedList')" aria-label="Numbered list" @click="editor.chain().focus().toggleOrderedList().run()"><ListOrdered aria-hidden="true" /></button>
          <span class="mx-1 h-4 w-px bg-line" />
          <button type="button" :class="tool" aria-label="Undo" @click="editor.chain().focus().undo().run()"><Undo2 aria-hidden="true" /></button>
          <button type="button" :class="tool" aria-label="Redo" @click="editor.chain().focus().redo().run()"><Redo2 aria-hidden="true" /></button>
        </div>
        <div class="sp-scroll flex-1 px-5 py-4">
          <EditorContent :editor="editor" />
        </div>
        <div class="border-t-[0.5px] border-line-soft px-5 py-3.5">
          <SopEffectiveDate id="draft-effective-on" v-model="takesEffect" />
        </div>
        <div class="sp-card-foot flex justify-end gap-2">
          <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
          <UiButton variant="primary" @click="save">Save draft</UiButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
