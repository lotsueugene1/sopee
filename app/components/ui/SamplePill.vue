<script setup lang="ts">
/** Marks something written for the demo, so nobody takes it for a real conversation or a real detection */
const { at } = defineProps<{ at: string | null | undefined }>()
const { isSample } = useSopee()
</script>

<template>
  <UiPill v-if="isSample(at)" tone="idle" title="Written for the demo, not taken from a real conversation" data-testid="sample-pill">Sample</UiPill>
</template>
