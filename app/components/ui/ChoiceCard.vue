<script setup lang="ts" generic="T extends string | number | boolean">
const model = defineModel<T | T[]>({ required: true })
/** As a checkbox its model is the list of values chosen */
const { value, name, title, hint, disabled = false, tag, type = 'radio' } = defineProps<{ value: T; name: string; title: string; hint?: string; disabled?: boolean; tag?: string; type?: 'radio' | 'checkbox' }>()
defineSlots<{ badge?: () => unknown; default?: () => unknown }>()
</script>

<template>
  <label
    class="relative flex gap-2.5 rounded-lg p-3 has-[:checked]:bg-accent-soft has-[:checked]:ring-accent-line"
    :class="[tag ? 'ring-1 ring-accent-line' : 'ring-[0.5px] ring-line-field', disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-surface-hover']"
  >
    <span v-if="tag" class="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-card px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap text-accent-ink shadow-sm ring-[0.5px] ring-accent-line">{{ tag }}</span>
    <input v-model="model" :type="type" :name="name" :value="value" :disabled="disabled" class="mt-0.5 shrink-0 accent-[var(--accent)]">
    <span class="min-w-0 flex-1">
      <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="text-[13px] font-medium" :class="disabled ? 'text-ink-3' : 'text-ink-1'">{{ title }}</span>
        <slot name="badge" />
      </span>
      <span v-if="hint" class="mt-0.5 block text-[12px]/4 text-ink-4">{{ hint }}</span>
      <slot />
    </span>
  </label>
</template>
