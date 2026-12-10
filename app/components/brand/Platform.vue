<script setup lang="ts">
import { FileText } from 'lucide-vue-next'
import type { LogoName } from './logos.generated'

/** Where an SOP lives. "sopee" means hosted in Sopee itself. */
const { kind, size = 16 } = defineProps<{ kind: string; size?: number }>()

const MARKS: Record<string, [LogoName, string]> = {
  google_docs: ['google_docs', 'Google Docs'],
  notion: ['notion', 'Notion'],
  confluence: ['confluence', 'Confluence'],
  sharepoint: ['sharepoint', 'SharePoint'],
  word: ['word', 'Microsoft Word'],
}
const mark = computed(() => MARKS[kind])
</script>

<template>
  <BrandLogo v-if="mark" :name="mark[0]" :size="size" :label="mark[1]" />
  <BrandMark v-else-if="kind === 'sopee'" :size="size" />
  <FileText v-else :size="size" class="shrink-0 text-ink-3" aria-label="Document" role="img" />
</template>
