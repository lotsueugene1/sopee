<script setup lang="ts">
definePageMeta({
  crumbs: ({ params, sopee }) => {
    const d = sopee.documentById(String(params.id))
    return [{ label: 'Library', to: d?.archived ? '/library?view=archived' : '/library' }, { label: d ? `${d.number} ${d.title}` : 'Document' }]
  },
})
const route = useRoute()
</script>

<template>
  <LibraryDocument :document-key="String(route.params.id)" />
</template>
