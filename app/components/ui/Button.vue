<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

const {
  variant = 'default',
  size = 'md',
  icon = false,
  to,
  type = 'button',
} = defineProps<{
  variant?: 'default' | 'primary' | 'ghost'
  size?: 'sm' | 'md'
  icon?: boolean
  to?: RouteLocationRaw
  type?: 'button' | 'submit'
}>()

const classes = computed(() => [
  'sp-btn',
  variant === 'primary' && 'sp-btn-primary',
  variant === 'ghost' && 'sp-btn-ghost',
  size === 'sm' && 'sp-btn-sm',
  icon && 'sp-btn-icon',
])
</script>

<template>
  <NuxtLink v-if="to" :to="to" :class="classes"><slot /></NuxtLink>
  <button v-else :type="type" :class="classes"><slot /></button>
</template>
