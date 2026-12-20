<script setup lang="ts">
import type { Component } from 'vue'
import {
  Bold, Check, ChevronDown, Code, Ellipsis, Heading2, Heading3, Info, Italic, Link2, List, ListChecks, ListOrdered, Minus, Pilcrow, Plus, Quote, Redo2, SquareCode, Strikethrough, Table2, Trash2,
  TriangleAlert, Undo2,
} from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { EditorContent, Extension, VueRenderer, useEditor, type ChainedCommands, type Editor } from '@tiptap/vue-3'
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { BubbleMenu, FloatingMenu } from '@tiptap/vue-3/menus'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { CellSelection } from '@tiptap/pm/tables'
import { Placeholder } from '@tiptap/extensions'
import Suggestion, { exitSuggestion } from '@tiptap/suggestion'
import { documentSchema, editorMarkdownOf } from '~/utils/document-schema'
import SlashMenu from './SlashMenu.vue'

// Markdown in, Markdown out (what Sopee stores, diffs and exports), so it
// only offers what Markdown keeps. Headings 2 and 3 become sections.
const { markdown, readonly = false, placeholder, autofocus = false, compact = false } = defineProps<{
  markdown: string
  readonly?: boolean
  /** What an empty document says, in place of the usual "Click here to start writing…" */
  placeholder?: string
  autofocus?: boolean
  /** Less room around the text, for one section's text inside a panel */
  compact?: boolean
}>()
const emit = defineEmits<{ change: [markdown: string] }>()

// ── blocks: added with "/", or from the toolbar's text styles, lists and Insert ─────────────
interface Block {
  label: string
  hint: string
  icon: Component
  keys: string
  /** Turns the current line into this block, keeping its text (or adds it, for a table or divider) */
  run: (c: ChainedCommands, e: Editor) => ChainedCommands
  /** The node that makes a line this kind of block. Blocks without one are only ever added. */
  is?: (n: PMNode) => boolean
}
/** Sopee renders "> [!NOTE]" quotes as callouts everywhere the document shows */
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/
const alertOf = (n: PMNode) => (n.type.name === 'blockquote' ? ALERT.exec(n.firstChild?.textContent ?? '')?.[1] ?? null : null)
/** The quote or callout around a position, and where its content starts */
const quoteAt = ($from: ResolvedPos) => {
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'blockquote') return { node: $from.node(d), start: $from.start(d) }
  return null
}
/** Lifting a line out of a callout can leave just its "[!NOTE]" marker behind: drop callouts that are only that */
const tidy = (c: ChainedCommands) => c.command(({ tr }) => {
  const empty: [number, number][] = []
  tr.doc.descendants((n, pos) => {
    if (n.type.name !== 'blockquote') return
    if (n.childCount === 1 && /^\[!\w+\]\s*$/.test(n.textContent)) empty.push([pos, pos + n.nodeSize])
    return false
  })
  for (const [from, to] of empty.reverse()) tr.delete(from, to)
  return true
})
/** Turns the line into a callout, with the marker on a line of its own above it; inside a callout, changes its kind */
const callout = (kind: string) => (c: ChainedCommands, e: Editor) => {
  const q = quoteAt(e.state.selection.$from)
  const marker = q && alertOf(q.node) ? ALERT.exec(q.node.firstChild!.textContent)![0] : null
  if (q && marker) return c.command(({ tr }) => (tr.insertText(`[!${kind}]`, q.start + 1, q.start + 1 + marker.length), true))
  return tidy(c.clearNodes().wrapIn('blockquote').command(({ tr }) => {
    const at = quoteAt(tr.selection.$from)
    if (!at) return false
    const { schema } = tr.doc.type
    tr.insert(at.start, schema.nodes.paragraph!.create(null, schema.text(`[!${kind}]`)))
    return true
  }))
}
const isList = (e: Editor) => e.isActive('bulletList') || e.isActive('orderedList') || e.isActive('taskList')
/** Switching between kinds of list keeps the whole list together; anything else starts from plain lines */
const list = (toggle: (c: ChainedCommands) => ChainedCommands) => (c: ChainedCommands, e: Editor) => tidy(toggle(isList(e) ? c : c.clearNodes()))
const BLOCKS: Block[] = ([
  { label: 'Normal text', hint: 'Plain writing', icon: Pilcrow, keys: 'text paragraph plain', run: (c) => tidy(c.clearNodes()) },
  { label: 'Section heading', hint: 'Starts a new section', icon: Heading2, keys: 'h2 heading title', run: (c) => tidy(c.clearNodes().setHeading({ level: 2 })), is: (n) => n.type.name === 'heading' && n.attrs.level === 2 },
  { label: 'Subsection heading', hint: 'A part of a section', icon: Heading3, keys: 'h3 heading', run: (c) => tidy(c.clearNodes().setHeading({ level: 3 })), is: (n) => n.type.name === 'heading' && n.attrs.level === 3 },
  { label: 'Numbered steps', hint: 'Steps done in order', icon: ListOrdered, keys: 'ordered list number 1.', run: list((c) => c.toggleOrderedList()), is: (n) => n.type.name === 'orderedList' },
  { label: 'Bulleted list', hint: 'Points in no particular order', icon: List, keys: 'unordered list bullet -', run: list((c) => c.toggleBulletList()), is: (n) => n.type.name === 'bulletList' },
  { label: 'Checklist', hint: 'Items to tick off', icon: ListChecks, keys: 'todo task checkbox', run: list((c) => c.toggleTaskList()), is: (n) => n.type.name === 'taskList' },
  { label: 'Table', hint: 'Rows and columns', icon: Table2, keys: 'grid', run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { label: 'Note', hint: 'A callout with helpful context', icon: Info, keys: 'callout info tip', run: callout('NOTE'), is: (n) => ['NOTE', 'TIP'].includes(alertOf(n) ?? '') },
  { label: 'Warning', hint: 'A callout for risks and must-dos', icon: TriangleAlert, keys: 'callout caution danger important', run: callout('WARNING'), is: (n) => ['WARNING', 'CAUTION', 'IMPORTANT'].includes(alertOf(n) ?? '') },
  { label: 'Quote', hint: 'Words from somewhere else', icon: Quote, keys: 'blockquote cite', run: (c) => tidy(c.clearNodes().wrapIn('blockquote')), is: (n) => n.type.name === 'blockquote' && !alertOf(n) },
  { label: 'Divider', hint: 'A line between parts', icon: Minus, keys: 'rule separator hr line', run: (c) => c.setHorizontalRule() },
  { label: 'Code', hint: 'Exact text, like commands', icon: SquareCode, keys: 'code block pre', run: (c) => tidy(c.clearNodes().setCodeBlock()), is: (n) => n.type.name === 'codeBlock' },
] satisfies Block[]).map((b) => ({ ...b, icon: markRaw(b.icon) }))
const block = (label: string) => BLOCKS.find((b) => b.label === label)!
const TEXT = BLOCKS[0]!
const STYLES = [TEXT, block('Section heading'), block('Subsection heading'), block('Quote')]
const LISTS = [
  { ...block('Bulleted list'), node: 'bulletList', shortcut: keys('Mod+Shift+8') },
  { ...block('Numbered steps'), node: 'orderedList', shortcut: keys('Mod+Shift+7') },
  { ...block('Checklist'), node: 'taskList', shortcut: keys('Mod+Shift+9') },
]
const INSERTS = [block('Table'), block('Note'), block('Warning'), block('Code'), block('Divider')]

/** The text style the cursor is in: a heading, a quote, or normal text */
function styleAt(e: Editor): Block {
  const $from = e.state.selection.$from
  for (let d = $from.depth; d > 0; d--) {
    const found = STYLES.find((b) => b.is?.($from.node(d)))
    if (found) return found
  }
  return TEXT
}
function setStyle(b: Block) {
  const e = editor.value
  if (!e || styleAt(e) === b) return void e?.commands.focus()
  b.run(e.chain().focus(), e).run()
}
const run = (b: Block) => editor.value && b.run(editor.value.chain().focus(), editor.value).run()

const SLASH = new PluginKey('slash')
const SlashCommands = Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    return [Suggestion<Block, Block>({
      editor: this.editor,
      pluginKey: SLASH,
      char: '/',
      startOfLine: true,
      allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
      items: ({ query }) => {
        const q = query.trim().toLowerCase()
        return BLOCKS.filter((b) => `${b.label} ${b.keys}`.toLowerCase().includes(q))
      },
      command: ({ editor: e, range, props: block }) => void block.run(e.chain().focus().deleteRange(range), e as Editor).run(),
      render: () => {
        let menu: VueRenderer | null = null
        let unmount: (() => void) | null = null
        return {
          onStart: (p) => {
            menu = new VueRenderer(SlashMenu, { props: { items: p.items, command: p.command }, editor: p.editor })
            unmount = p.mount(menu.element as HTMLElement)
          },
          onUpdate: (p) => menu?.updateProps({ items: p.items, command: p.command }),
          onKeyDown: ({ event, view }) => {
            if (event.key === 'Escape') {
              exitSuggestion(view, SLASH)
              return true
            }
            return (menu?.ref as { onKeyDown?: (e: KeyboardEvent) => boolean } | null)?.onKeyDown?.(event) ?? false
          },
          onExit: () => {
            unmount?.()
            menu?.destroy()
            menu = unmount = null
          },
        }
      },
    })]
  },
})

/** Shows "> [!NOTE]" quotes as the callouts they become, while you write them */
const CalloutLook = Extension.create({
  name: 'calloutLook',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('calloutLook'),
      props: {
        decorations(state) {
          const marks: Decoration[] = []
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'blockquote') return
            const first = node.firstChild
            const alert = first?.type.name === 'paragraph' ? ALERT.exec(first.textContent) : null
            if (!alert) return
            marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'sp-callout', 'data-kind': alert[1]!.toLowerCase() }))
            marks.push(Decoration.inline(pos + 2, pos + 2 + alert[0].length, { class: 'sp-callout-marker' }))
          })
          return DecorationSet.create(state.doc, marks)
        },
      },
    })]
  },
})

const linkOpen = ref(false)
const editor = useEditor({
  content: markdown,
  editable: !readonly,
  autofocus: autofocus && 'start',
  extensions: [
    ...documentSchema(),
    Placeholder.configure({
      placeholder: ({ editor: e, node }) => node.type.name === 'heading'
        ? (node.attrs.level === 2 ? 'Section heading' : 'Subsection heading')
        : e.isEmpty ? (placeholder ?? 'Click here to start writing, or type / for headings, steps, checklists and tables') : 'Type / to add a heading, list, table or callout',
    }),
    SlashCommands,
    CalloutLook,
  ],
  editorProps: { attributes: { class: 'sp-prose sp-doc', 'aria-label': 'Document text', role: 'textbox', 'aria-multiline': 'true' } },
  onUpdate: ({ editor: e }) => emit('change', editorMarkdownOf(e)),
  onSelectionUpdate: () => (linkOpen.value = false),
})
onBeforeUnmount(() => editor.value?.destroy())
watch(() => readonly, (r) => editor.value?.setEditable(!r))

// ── formatting text ───────────────────────────────────────────────────────────────────────
const MARKS = [
  { name: 'bold', label: 'Bold', icon: markRaw(Bold), shortcut: keys('Mod+B'), run: (c: ChainedCommands) => c.toggleBold() },
  { name: 'italic', label: 'Italic', icon: markRaw(Italic), shortcut: keys('Mod+I'), run: (c: ChainedCommands) => c.toggleItalic() },
  { name: 'strike', label: 'Strikethrough', icon: markRaw(Strikethrough), shortcut: keys('Mod+Shift+S'), run: (c: ChainedCommands) => c.toggleStrike(), more: true },
  { name: 'code', label: 'Code', icon: markRaw(Code), shortcut: keys('Mod+E'), run: (c: ChainedCommands) => c.toggleCode(), more: true },
]

// ── formatting a selection ────────────────────────────────────────────────────────────────
interface MenuState { editor: { isEditable: boolean; isActive: (name: string) => boolean }; element: HTMLElement; view: EditorView; state: EditorState; from: number; to: number }
function showTextMenu({ editor: e, element, view, state, from, to }: MenuState) {
  const focused = view.hasFocus() || element.contains(document.activeElement)
  return focused && e.isEditable && !state.selection.empty && !(state.selection instanceof CellSelection)
    && !e.isActive('codeBlock') && state.doc.textBetween(from, to).trim().length > 0
}

const linkUrl = ref('')
const linkInput = useTemplateRef<HTMLInputElement>('linkInput')
function openLink() {
  linkUrl.value = (editor.value?.getAttributes('link').href as string | undefined) ?? 'https://'
  linkOpen.value = true
  nextTick(() => linkInput.value?.select())
}
/** From the toolbar: link the selected text, or edit the link the cursor is in */
function linkFromToolbar() {
  const e = editor.value
  if (!e) return
  if (e.state.selection.empty) e.chain().focus().extendMarkRange('link').run()
  else e.commands.focus()
  openLink()
}
function applyLink() {
  const url = linkUrl.value.trim()
  const chain = editor.value!.chain().focus().extendMarkRange('link')
  if (!url || url === 'https://') chain.unsetLink().run()
  else if (/^(https?:\/\/|mailto:)/i.test(url)) chain.setLink({ href: url }).run()
  linkOpen.value = false
}
function closeLink(refocus: boolean) {
  linkOpen.value = false
  if (refocus) editor.value?.commands.focus()
  // Let the menu check again whether it should still show
  else nextTick(() => {
    const e = editor.value
    if (e) e.view.dispatch(e.state.tr)
  })
}
function onLinkBlur(e: FocusEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) closeLink(false)
}

// ── tables ────────────────────────────────────────────────────────────────────────────────
const showTableMenu = ({ editor: e, view }: MenuState) => e.isEditable && view.hasFocus() && e.isActive('table')
/** The table menu sits under the table the cursor is in, not under the cursor */
function tableAnchor() {
  const e = editor.value
  if (!e) return null
  const { node } = e.view.domAtPos(e.state.selection.from)
  const table = (node instanceof Element ? node : node.parentElement)?.closest('table')
  return table ? { getBoundingClientRect: () => table.getBoundingClientRect(), contextElement: table } : null
}

const tool = 'sp-btn sp-btn-ghost sp-btn-sm sp-btn-icon data-[on=true]:bg-surface-hover data-[on=true]:text-ink-1'
const sep = 'mx-0.5 h-4 w-px shrink-0 bg-line'
const pop = 'flex items-center gap-0.5 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card'
</script>

<template>
  <div class="sp-editor" :class="compact && 'sp-editor-compact'">
    <!-- Stays at the top of the screen while you scroll a long document -->
    <div
      v-if="editor && !readonly" class="sp-scroll sticky top-0 z-30 flex items-center gap-0.5 overflow-x-auto rounded-t-card border-b-[0.5px] border-line-soft bg-surface-card px-2 py-1.5"
      :class="!compact && 'sm:px-3'" role="toolbar" aria-label="Formatting"
    >
      <button type="button" :class="tool" class="max-sm:hidden" aria-label="Undo" :title="`Undo (${keys('Mod+Z')})`" :disabled="!editor.can().undo()" @mousedown.prevent @click="editor.chain().focus().undo().run()"><Undo2 aria-hidden="true" /></button>
      <button type="button" :class="tool" class="max-sm:hidden" aria-label="Redo" :title="`Redo (${keys('Mod+Shift+Z')})`" :disabled="!editor.can().redo()" @mousedown.prevent @click="editor.chain().focus().redo().run()"><Redo2 aria-hidden="true" /></button>
      <span :class="sep" class="max-sm:hidden" />
      <DropdownMenuRoot>
        <DropdownMenuTrigger class="sp-btn sp-btn-ghost sp-btn-sm w-[118px] shrink-0 justify-between sm:w-40" :aria-label="`Text style: ${styleAt(editor).label}`" title="Text style">
          <span class="truncate">{{ styleAt(editor).label }}</span>
          <ChevronDown class="!size-3.5 text-ink-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <!-- Leaves focus in the document, where the change was made -->
          <DropdownMenuContent align="start" :side-offset="4" class="z-50 w-56 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card" @close-auto-focus.prevent>
            <DropdownMenuItem v-for="b in STYLES" :key="b.label" class="sp-menu-item" @select="setStyle(b)">
              <component :is="b.icon" aria-hidden="true" /> <span class="flex-1">{{ b.label }}</span>
              <Check v-if="b === styleAt(editor)" class="!size-3.5 text-accent-ink" aria-label="Current" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
      <span :class="sep" />
      <button
        v-for="m in MARKS" :key="m.name" type="button" :class="[tool, m.more && 'max-sm:hidden']" :data-on="editor.isActive(m.name)" :disabled="!m.run(editor.can().chain().focus()).run()"
        :aria-label="m.label" :aria-pressed="editor.isActive(m.name)" :title="`${m.label} (${m.shortcut})`" @mousedown.prevent @click="m.run(editor.chain().focus()).run()"
      ><component :is="m.icon" aria-hidden="true" /></button>
      <button
        type="button" :class="tool" :data-on="editor.isActive('link')" :disabled="editor.state.selection.empty && !editor.isActive('link')"
        aria-label="Link" :title="editor.state.selection.empty && !editor.isActive('link') ? 'Select text to link it' : 'Link'" @mousedown.prevent @click="linkFromToolbar"
      ><Link2 aria-hidden="true" /></button>
      <span :class="sep" />
      <button
        v-for="l in LISTS" :key="l.node" type="button" :class="[tool, l.node === 'taskList' && 'max-sm:hidden']" :data-on="editor.isActive(l.node)"
        :aria-label="l.label" :aria-pressed="editor.isActive(l.node)" :title="`${l.label} (${l.shortcut})`" @mousedown.prevent @click="run(l)"
      ><component :is="l.icon" aria-hidden="true" /></button>
      <!-- A phone has room for the common ones; the rest wait here -->
      <DropdownMenuRoot>
        <DropdownMenuTrigger :class="tool" class="sm:hidden" aria-label="More formatting" title="More formatting"><Ellipsis aria-hidden="true" /></DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="start" :side-offset="4" class="z-50 w-52 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card" @close-auto-focus.prevent>
            <DropdownMenuItem class="sp-menu-item" :disabled="!editor.can().undo()" @select="editor.chain().focus().undo().run()"><Undo2 aria-hidden="true" /> Undo</DropdownMenuItem>
            <DropdownMenuItem class="sp-menu-item" :disabled="!editor.can().redo()" @select="editor.chain().focus().redo().run()"><Redo2 aria-hidden="true" /> Redo</DropdownMenuItem>
            <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
            <DropdownMenuItem v-for="m in MARKS.filter((x) => x.more)" :key="m.name" class="sp-menu-item" @select="m.run(editor.chain().focus()).run()">
              <component :is="m.icon" aria-hidden="true" /> <span class="flex-1">{{ m.label }}</span>
              <Check v-if="editor.isActive(m.name)" class="!size-3.5 text-accent-ink" aria-label="On" />
            </DropdownMenuItem>
            <DropdownMenuItem class="sp-menu-item" @select="run(LISTS[2]!)">
              <ListChecks aria-hidden="true" /> <span class="flex-1">Checklist</span>
              <Check v-if="editor.isActive('taskList')" class="!size-3.5 text-accent-ink" aria-label="On" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
      <span :class="sep" />
      <DropdownMenuRoot>
        <DropdownMenuTrigger class="sp-btn sp-btn-ghost sp-btn-sm shrink-0" aria-label="Insert" title="Insert a table, callout, code or divider">
          <Plus aria-hidden="true" /><span class="max-sm:hidden">Insert</span><ChevronDown class="!size-3.5 text-ink-4 max-sm:hidden" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="start" :side-offset="4" class="z-50 w-64 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card" @close-auto-focus.prevent>
            <DropdownMenuItem
              v-for="b in INSERTS" :key="b.label" class="sp-menu-item"
              :disabled="b.label === 'Table' && !editor.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true })" @select="run(b)"
            >
              <component :is="b.icon" aria-hidden="true" />
              <span class="flex min-w-0 flex-1 flex-col"><span>{{ b.label }}</span><span class="text-[11.5px] text-ink-4">{{ b.hint }}</span></span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>
    <EditorContent :editor="editor" :class="compact ? 'px-4 py-3' : 'px-6 py-6 sm:px-12 sm:py-10'" />

    <template v-if="editor && !readonly">
      <BubbleMenu :editor="editor" plugin-key="textMenu" :should-show="showTextMenu" :options="{ placement: 'top', offset: 8 }" class="z-40">
        <form v-if="linkOpen" :class="pop" @submit.prevent="applyLink" @focusout="onLinkBlur">
          <input
            ref="linkInput" v-model="linkUrl" class="sp-field h-7 w-60 text-[12.5px]" placeholder="https://" aria-label="Link address"
            @keydown.esc.prevent="closeLink(true)"
          >
          <!-- Keeps focus in the field, so Safari doesn't close the form before it submits -->
          <UiButton size="sm" type="submit" @mousedown.prevent>Apply</UiButton>
        </form>
        <div v-else :class="pop" role="toolbar" aria-label="Formatting">
          <button type="button" :class="tool" :data-on="editor.isActive('heading', { level: 2 })" aria-label="Section heading" title="Section heading" @mousedown.prevent @click="editor.chain().focus().toggleHeading({ level: 2 }).run()"><Heading2 aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('heading', { level: 3 })" aria-label="Subsection heading" title="Subsection heading" @mousedown.prevent @click="editor.chain().focus().toggleHeading({ level: 3 }).run()"><Heading3 aria-hidden="true" /></button>
          <span :class="sep" />
          <button type="button" :class="tool" :data-on="editor.isActive('bold')" aria-label="Bold" :title="`Bold (${keys('Mod+B')})`" @mousedown.prevent @click="editor.chain().focus().toggleBold().run()"><Bold aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('italic')" aria-label="Italic" :title="`Italic (${keys('Mod+I')})`" @mousedown.prevent @click="editor.chain().focus().toggleItalic().run()"><Italic aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('strike')" aria-label="Strikethrough" title="Strikethrough" @mousedown.prevent @click="editor.chain().focus().toggleStrike().run()"><Strikethrough aria-hidden="true" /></button>
          <button type="button" :class="tool" :data-on="editor.isActive('code')" aria-label="Code" title="Code" @mousedown.prevent @click="editor.chain().focus().toggleCode().run()"><Code aria-hidden="true" /></button>
          <span :class="sep" />
          <button type="button" :class="tool" :data-on="editor.isActive('link')" aria-label="Link" title="Link" @mousedown.prevent @click="openLink"><Link2 aria-hidden="true" /></button>
        </div>
      </BubbleMenu>

      <BubbleMenu
        :editor="editor" plugin-key="tableMenu" :should-show="showTableMenu" :get-referenced-virtual-element="tableAnchor"
        :options="{ placement: 'bottom-start', offset: 6 }" class="z-30"
      >
        <div :class="pop" role="toolbar" aria-label="Table">
          <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" title="Add a row below" @mousedown.prevent @click="editor.chain().focus().addRowAfter().run()"><Plus aria-hidden="true" /> Row</button>
          <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" title="Add a column to the right" @mousedown.prevent @click="editor.chain().focus().addColumnAfter().run()"><Plus aria-hidden="true" /> Column</button>
          <span :class="sep" />
          <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" @mousedown.prevent @click="editor.chain().focus().deleteRow().run()">Delete row</button>
          <button type="button" class="sp-btn sp-btn-ghost sp-btn-sm" @mousedown.prevent @click="editor.chain().focus().deleteColumn().run()">Delete column</button>
          <button type="button" :class="tool" aria-label="Delete table" title="Delete table" @mousedown.prevent @click="editor.chain().focus().deleteTable().run()"><Trash2 aria-hidden="true" /></button>
        </div>
      </BubbleMenu>

      <FloatingMenu :editor="editor" plugin-key="blockMenu" :options="{ placement: 'left', offset: 10 }" class="z-30">
        <button
          type="button" :class="tool" class="text-ink-4" aria-label="Add a block" title="Add a block"
          @mousedown.prevent @click="editor.chain().focus().insertContent('/').run()"
        ><Plus aria-hidden="true" /></button>
      </FloatingMenu>
    </template>
  </div>
</template>
