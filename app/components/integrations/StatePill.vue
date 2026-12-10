<script setup lang="ts">
import { CircleCheck, CircleDashed, CirclePause, TriangleAlert } from 'lucide-vue-next'
import type { ConnectionState } from '~/composables/useIntegrations'

defineProps<{ state: ConnectionState }>()
</script>

<template>
  <UiPill v-if="state === 'connected'" tone="ok" :icon="CircleCheck">Connected</UiPill>
  <UiPill v-else-if="state === 'attention'" tone="warn" :icon="TriangleAlert">Needs reconnecting</UiPill>
  <UiPill v-else-if="state === 'available'" tone="idle" :icon="CircleDashed">Not connected</UiPill>
  <UiPill v-else tone="idle" :icon="CirclePause">Not available yet</UiPill>
</template>
