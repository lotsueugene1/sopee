<script setup lang="ts">
definePageMeta({
  crumbs: ({ params, training, sopee }) => {
    const key = String(params.doc).toLowerCase()
    const d = sopee.documents.value.find((x) => x.number.toLowerCase() === key || x.id === key)
    return [
      { label: 'Training', to: '/training' },
      { label: training(String(params.id)) ?? 'Training', to: `/training/${String(params.id)}` },
      { label: d ? `${d.number} ${d.title}` : 'Document' },
    ]
  },
})
const route = useRoute()
</script>

<template>
  <LibraryDocument :document-key="String(route.params.doc)" :training-id="String(route.params.id)" />
</template>
