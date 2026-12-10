<script setup lang="ts">
import type { NuxtError } from '#app'
import { PhCompass, PhWarningCircle } from '@phosphor-icons/vue'

/**
 * Shown for a missing page or record (404) and for anything that crashes the app.
 * It deliberately skips the app shell: if the shell itself failed, drawing it again would fail again.
 */
const props = defineProps<{ error: NuxtError }>()

const notFound = computed(() => props.error.statusCode === 404)
const title = computed(() => (notFound.value ? props.error.statusMessage || 'Page not found' : 'Something went wrong'))
const body = computed(() =>
  notFound.value
    ? 'It may have been removed, or the link is wrong.'
    : 'Sopee hit an error it couldn’t recover from. Reloading usually fixes it.',
)
useHead({ title: () => `${title.value} · Sopee` })

const home = () => clearError({ redirect: '/' })
const retry = () => (notFound.value ? clearError({ redirect: '/' }) : window.location.reload())
</script>

<template>
  <main class="flex min-h-dvh flex-col bg-surface-app text-ink-1">
    <header class="flex h-14 items-center gap-2 px-5">
      <BrandMark :size="18" mono class="text-ink-1" />
      <span class="text-[14px] font-medium tracking-[-0.01em]">Sopee</span>
    </header>

    <div class="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
      <span class="flex size-10 items-center justify-center rounded-[10px] border-[0.5px] border-line-control bg-surface-raised text-ink-3 shadow-tile" aria-hidden="true">
        <component :is="notFound ? PhCompass : PhWarningCircle" :size="20" weight="fill" />
      </span>
      <p class="mt-4 font-mono text-[12px] text-ink-4">Error {{ error.statusCode }}</p>
      <h1 class="mt-1 text-[20px]/7 font-medium tracking-[-0.015em]">{{ title }}</h1>
      <p class="mt-1 max-w-sm text-[13px]/5 text-pretty text-ink-3">{{ body }}</p>
      <div class="mt-5 flex items-center gap-2">
        <UiButton v-if="!notFound" @click="home">Go to Home</UiButton>
        <UiButton variant="primary" @click="retry">{{ notFound ? 'Go to Home' : 'Reload' }}</UiButton>
      </div>
    </div>
  </main>
</template>
