<script setup lang="ts">
// The assistant is Sopee Agent now, at /agent. Old links and bookmarks land there; the router keeps
// what they asked (?about=, ?q=) on a redirect.
definePageMeta({ redirect: (to) => (to.params.id ? `/agent/${String(to.params.id)}` : '/agent') })
</script>

<template>
  <div />
</template>
