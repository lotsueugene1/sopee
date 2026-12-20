<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import type { TrainingCertificate } from '#shared/training'

/** A certificate someone was awarded for finishing a training, with its number, to download */
const { certificate, title } = defineProps<{ certificate: TrainingCertificate; title: string }>()
const training = useTraining()
const { shortDate } = useFormat()
const { notify } = useToast()
const busy = ref(false)
async function download() {
  busy.value = true
  const r = await training.downloadCertificate(certificate.id)
  busy.value = false
  if (r.error) notify(r.error)
}
</script>

<template>
  <div class="flex items-center gap-2 text-[12.5px]/5" data-testid="certificate">
    <span class="min-w-0 flex-1">
      <span class="block text-ink-1">Completed {{ shortDate(certificate.completedAt) }}</span>
      <span class="block font-mono text-[12px]/4 text-ink-4">{{ certificate.number }}</span>
    </span>
    <UiButton
      size="sm" variant="ghost" icon :disabled="busy" title="Download certificate"
      :aria-label="`Download the certificate for ${title}`" @click="download"
    ><Download aria-hidden="true" /></UiButton>
  </div>
</template>
