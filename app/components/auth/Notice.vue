<script setup lang="ts">
const { tone = 'ok' } = defineProps<{ tone?: 'ok' | 'bad' | 'warn' }>()
</script>

<template>
  <div
    :role="tone === 'bad' ? 'alert' : 'status'"
    class="mb-4 rounded-lg px-3 py-2 text-center text-[13px]/5 font-medium"
    :class="{ ok: 'bg-ok-soft text-ok', bad: 'bg-bad-soft text-bad', warn: 'bg-warn-soft text-ink-2' }[tone]"
  ><slot /></div>
</template>
