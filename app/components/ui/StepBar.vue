<script setup lang="ts">
/** One segment a step, filled once it's done, with "{done} of {n} done" beside it, or `text` */
const { done, label, text } = defineProps<{ done: boolean[]; label: string; text?: string }>()
const count = computed(() => done.filter(Boolean).length)
const said = computed(() => text ?? `${count.value} of ${done.length} done`)
</script>

<template>
  <div class="flex items-center gap-3">
    <div
      class="flex min-w-0 grow items-center gap-1"
      role="progressbar"
      :aria-label="label"
      aria-valuemin="0"
      :aria-valuemax="done.length"
      :aria-valuenow="count"
      :aria-valuetext="said"
    >
      <span v-for="(d, i) in done" :key="i" class="h-1 min-w-px grow rounded-xs transition-colors duration-300" :class="d ? 'bg-ok' : 'bg-line-field'" />
    </div>
    <span class="shrink-0 text-[13px]/5 font-medium text-ink-2 tabular-nums" aria-hidden="true">{{ said }}</span>
  </div>
</template>
