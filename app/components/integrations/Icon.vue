<script setup lang="ts">
import { Video } from 'lucide-vue-next'
import type { ProviderInfo } from '#shared/integrations'

const { provider, size = 20 } = defineProps<{ provider: Pick<ProviderInfo, 'logo' | 'name'>; size?: number }>()
</script>

<template>
  <span class="grid shrink-0 place-items-center rounded-[10px] bg-surface-card shadow-chip ring-[0.5px] ring-line-card" :style="{ width: `${size * 2}px`, height: `${size * 2}px` }">
    <BrandLogo v-if="provider.logo" :name="provider.logo" :size="size" />
    <Video v-else class="text-accent" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true" />
  </span>
</template>
