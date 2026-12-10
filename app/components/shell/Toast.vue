<script setup lang="ts">
const { message } = useToast()
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex justify-center" aria-live="polite">
    <Transition enter-from-class="opacity-0 translate-y-2" leave-to-class="opacity-0" enter-active-class="transition duration-150" leave-active-class="transition duration-150">
      <div v-if="message" role="status" class="pointer-events-auto rounded-full bg-ink-1 px-4 py-2 text-[13px] font-medium text-surface-app shadow-pop">{{ message }}</div>
    </Transition>
  </div>
</template>
