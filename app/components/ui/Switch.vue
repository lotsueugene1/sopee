<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

defineProps<{ disabled?: boolean }>()
const on = defineModel<boolean>({ required: true })
</script>

<template>
  <SwitchRoot v-model="on" :disabled="disabled" class="relative h-5 w-9 shrink-0 rounded-full bg-surface-raised transition-colors disabled:opacity-50 data-[state=checked]:bg-accent">
    <SwitchThumb class="block size-4 translate-x-0.5 rounded-full bg-white shadow-chip transition-transform data-[state=checked]:translate-x-[18px]" />
  </SwitchRoot>
</template>
