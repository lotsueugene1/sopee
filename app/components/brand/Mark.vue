<script setup lang="ts">
const { size = 28, mono = false } = defineProps<{ size?: number; mono?: boolean }>()
const cut = useId()
</script>

<!-- Sopee mark: a conversation bubble resolving into ruled lines of a procedure -->
<template>
  <!-- One colour, follows `color`: for the app chrome -->
  <svg v-if="mono" :width="size" :height="size" viewBox="0 0 20 20" aria-hidden="true">
    <mask :id="cut">
      <rect width="20" height="20" fill="#fff" />
      <path d="M6.25 7h7.5M6.25 10h4.5" stroke="#000" stroke-width="1.7" stroke-linecap="round" />
    </mask>
    <path
      d="M1.75 3.75c0-1.1.9-2 2-2h12.5c1.1 0 2 .9 2 2v8.5c0 1.1-.9 2-2 2H9.4l-4.3 3.5c-.55.45-1.35.06-1.35-.65v-2.85a2 2 0 0 1-2-2v-8.5Z"
      fill="currentColor"
      :mask="`url(#${cut})`"
    />
  </svg>
  <svg v-else :width="size" :height="size" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="sp-mark" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="var(--accent-from)" />
        <stop offset="1" stop-color="var(--accent-to)" />
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="8" fill="url(#sp-mark)" />
    <path d="M9 10.5C9 9.67 9.67 9 10.5 9h11c.83 0 1.5.67 1.5 1.5v7c0 .83-.67 1.5-1.5 1.5H15l-3.6 3.1c-.33.28-.84.05-.84-.39V19h-.06A1.5 1.5 0 0 1 9 17.5v-7Z" fill="#fff" fill-opacity=".95" />
    <path d="M12.5 12.75h7M12.5 15.25h4.5" stroke="var(--accent-to)" stroke-width="1.5" stroke-linecap="round" />
  </svg>
</template>
