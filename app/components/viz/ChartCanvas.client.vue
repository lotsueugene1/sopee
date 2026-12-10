<script setup lang="ts">
/* ECharts lives only in this chunk; VizChart loads it on demand so other pages never pay for it. */
import { use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import VChart from 'vue-echarts'
import type { EChartsCoreOption } from 'echarts/core'
import type { VizTokens } from '~/composables/useVizTokens'

use([SVGRenderer, BarChart, LineChart, GridComponent, TooltipComponent])

const { build } = defineProps<{ build: (t: VizTokens) => EChartsCoreOption }>()

const tokens = useVizTokens()
const option = computed(() => (tokens.value ? build(tokens.value) : null))
</script>

<template>
  <VChart v-if="option" :option="option" autoresize />
</template>
