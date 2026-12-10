<script setup lang="ts">
/**
 * The Sopee name as the logo: lowercase, with the “ee” in Sopee blue and no mark beside it.
 * `short` gives just the s, for the collapsed sidebar. The “sop” follows `color`.
 */
const { size = 20, short = false } = defineProps<{ size?: number; short?: boolean }>()
</script>

<template>
  <span class="sp-wordmark" :style="{ fontSize: `${size}px` }" :aria-label="short ? 'Sopee' : undefined">
    <template v-if="short"><span class="text-accent">s</span></template>
    <template v-else>sop<span class="text-accent">ee</span></template>
  </span>
</template>
