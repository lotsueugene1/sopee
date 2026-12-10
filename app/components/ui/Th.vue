<script setup lang="ts">
import type { Component } from 'vue'

const { icon, align = 'left' } = defineProps<{ icon?: Component; align?: 'left' | 'right' }>()
</script>

<template>
  <th scope="col">
    <span class="flex items-center gap-2" :class="align === 'right' && 'justify-end'">
      <component :is="icon" v-if="icon" :size="14" weight="fill" class="shrink-0 text-ink-4" aria-hidden="true" />
      <slot />
    </span>
  </th>
</template>
