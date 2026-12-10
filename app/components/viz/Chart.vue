<script setup lang="ts">
import type { EChartsCoreOption } from 'echarts/core'
import type { VizTokens } from '~/composables/useVizTokens'

/*
 * Server-rendered frame at the final size, so the page never shifts; the ECharts canvas inside
 * is a lazy, client-only chunk fetched when a chart actually renders.
 */
const { build, height = 260, label } = defineProps<{
  build: (t: VizTokens) => EChartsCoreOption
  height?: number
  label: string
}>()
</script>

<template>
  <!-- Height includes the x-axis band, so the card never gets a nested scroll -->
  <div :style="{ height: `${height}px` }" role="img" :aria-label="label">
    <LazyVizChartCanvas :build="build" />
  </div>
</template>
