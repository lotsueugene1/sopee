<script setup lang="ts">
// Documents are edited on their own page now. Old links and bookmarks land there, with the editor open.
definePageMeta({ redirect: (to) => ({ path: `/library/${String(to.params.id)}`, query: { edit: '1' } }) })
</script>

<template>
  <div />
</template>
