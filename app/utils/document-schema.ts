import { Editor, type Extensions } from '@tiptap/vue-3'

type AnyEditor = Pick<Editor, 'storage'>
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from 'tiptap-markdown'

/*
 * What a Library document can hold, and how it reads and writes Markdown. The editor adds its
 * menus on top. Tiptap is large, so import this module only where something is being edited.
 */
export function documentSchema(): Extensions {
  return [
    StarterKit.configure({ heading: { levels: [2, 3, 4] }, underline: false, link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    Markdown.configure({ html: false, tightLists: true, linkify: true, transformPastedText: true }),
  ]
}

export const editorMarkdownOf = (e: AnyEditor): string => (e.storage as unknown as { markdown: { getMarkdown(): string } }).markdown.getMarkdown()

/**
 * Markdown the way the editor writes it. Compare edits against this rather than the stored text,
 * so the editor's own tidying (list markers, emphasis style) never counts as a change.
 */
export function asEditorWrites(markdown: string): string {
  const e = new Editor({ extensions: documentSchema(), content: markdown })
  try {
    return editorMarkdownOf(e)
  } finally {
    e.destroy()
  }
}
