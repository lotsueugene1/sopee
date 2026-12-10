<script setup lang="ts">
import { LOGOS, type LogoName } from './logos.generated'

/*
 * An official brand mark, fitted inside a square of `size` px. Bodies are build-time
 * constants from scripts/build-brand-logos.mjs (sanitised, never user input), so v-html is
 * safe; gradient ids get a per-instance prefix so two copies on one page never collide.
 */
const { name, size = 18, label } = defineProps<{ name: LogoName; size?: number; label?: string }>()

const uid = useId()
const logo = computed(() => LOGOS[name])
const body = computed(() => logo.value.body.replace(/__ID(\d+)__/g, (_, n) => `${uid}-${n}`))
</script>

<template>
  <svg
    :width="size" :height="size" :viewBox="logo.viewBox" preserveAspectRatio="xMidYMid meet"
    :role="label ? 'img' : undefined" :aria-label="label" :aria-hidden="label ? undefined : 'true'"
    class="shrink-0" v-html="body"
  />
</template>
