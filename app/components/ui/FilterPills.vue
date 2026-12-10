<script setup lang="ts">
const { options, label } = defineProps<{ options: { value: string; label: string; count?: number }[]; label?: string }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="label"
    class="flex h-[31px] max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-[8px] border-[0.5px] border-line-soft bg-surface-well p-0.5 shadow-well [scrollbar-width:none]"
  >
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      class="flex h-[26px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px]/4 font-medium tracking-[-0.005em] whitespace-nowrap transition-colors duration-150"
      :class="model === o.value
        ? 'bg-surface-pill text-ink-1 shadow-[0_1px_1.5px_rgb(0_0_0/0.18),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:shadow-[0_1px_1.5px_rgb(0_0_0/0.5),inset_0_1px_0_rgb(255_255_255/0.05)]'
        : 'text-ink-3 hover:text-ink-2'"
      @click="model = o.value"
    >
      {{ o.label }}
      <span v-if="o.count !== undefined" class="font-mono text-[11.5px]/4 font-normal" :class="model === o.value ? 'text-ink-2' : 'text-ink-5'">{{ o.count }}</span>
    </button>
  </div>
</template>
