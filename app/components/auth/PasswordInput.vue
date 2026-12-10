<script setup lang="ts">
import { Eye, EyeOff } from 'lucide-vue-next'

/** A password field with a show/hide toggle. Attributes (id, autocomplete, aria-*) go to the input. */
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ default: '' })
const shown = ref(false)
</script>

<template>
  <div class="relative">
    <input v-model="model" v-bind="$attrs" :type="shown ? 'text' : 'password'" class="sp-field pr-10">
    <button
      type="button" class="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-ink-4 hover:text-ink-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      :aria-label="shown ? 'Hide password' : 'Show password'" :aria-pressed="shown" @click="shown = !shown"
    >
      <component :is="shown ? EyeOff : Eye" class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>
