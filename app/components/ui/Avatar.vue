<script setup lang="ts">
const { initials, size = 28, hue } = defineProps<{ initials: string; size?: number; hue?: number }>()

// Stable soft tint per person, derived from their initials
const tint = computed(() => {
  const h = hue ?? [...initials].reduce((acc, c) => acc + c.charCodeAt(0) * 37, 0) % 360
  return { background: `oklch(0.94 0.035 ${h})`, color: `oklch(0.42 0.09 ${h})` }
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-tight dark:!bg-surface-avatar dark:!text-ink-2"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px`, ...tint }"
    aria-hidden="true"
  >{{ initials }}</span>
</template>
