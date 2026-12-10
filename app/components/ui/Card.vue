<script setup lang="ts">
const { as = 'section' } = defineProps<{ as?: string }>()
</script>

<template>
  <component :is="as" class="sp-card">
    <slot />
    <div v-if="$slots.footer" class="sp-card-foot mt-auto">
      <slot name="footer" />
    </div>
  </component>
</template>
