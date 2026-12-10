<script setup lang="ts">
import type { Component } from 'vue'
import type { Tone } from '#shared/types/sopee'

const { tone = 'neutral', dot = false, icon } = defineProps<{ tone?: Tone; dot?: boolean; icon?: Component }>()

const INK: Partial<Record<Tone, string>> = { accent: 'var(--accent-ink)', idle: 'var(--ink-3)' }
const style = computed(() => (tone === 'neutral' ? {} : { '--pill-ink': INK[tone] ?? `var(--${tone})` }))
</script>

<template>
  <span class="sp-pill" :class="{ 'sp-pill-dot': dot && !icon }" :style="style">
    <component :is="icon" v-if="icon" :stroke-width="2.3" aria-hidden="true" />
    <slot />
  </span>
</template>
