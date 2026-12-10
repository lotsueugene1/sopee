<script setup lang="ts">
import { X } from 'lucide-vue-next'

/**
 * When a change takes effect. Empty means "as soon as it's published", which is most changes;
 * a date is for changes agreed now that apply later (or that apply from a day already past).
 */
const model = defineModel<string | null>({ default: null })
const { id = 'effective-on' } = defineProps<{ id?: string }>()
const { calendarDay, today } = useFormat()

const hint = computed(() => {
  if (!model.value) return 'Leave empty if it applies as soon as it’s published.'
  return model.value > today()
    ? `Published when approved, but in force from ${calendarDay(model.value)}. Until then the current version still applies.`
    : `Recorded as in force from ${calendarDay(model.value)}, a day already past.`
})
</script>

<template>
  <div>
    <label :for="id" class="mb-1 block text-[12.5px] font-medium text-ink-2">Takes effect <span class="font-normal text-ink-4">(optional)</span></label>
    <div class="flex items-center gap-1.5">
      <input
        :id="id" type="date" class="sp-field max-w-[180px] tabular-nums" min="2000-01-01" max="2099-12-31"
        :value="model ?? ''" :aria-describedby="`${id}-hint`"
        @change="model = ($event.target as HTMLInputElement).value || null"
      >
      <UiButton v-if="model" variant="ghost" size="sm" icon aria-label="Clear the date: takes effect when published" @click="model = null"><X aria-hidden="true" /></UiButton>
    </div>
    <p :id="`${id}-hint`" class="mt-1 text-[12px]/4 text-pretty text-ink-4">{{ hint }}</p>
  </div>
</template>
