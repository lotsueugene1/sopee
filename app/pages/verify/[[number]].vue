<script setup lang="ts">
import { CircleAlert } from 'lucide-vue-next'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Check a certificate · Sopee' })

interface Checked { number: string; name: string | null; training: string; workspace: string; completedOn: string }

const route = useRoute()
const number = ref(String(route.params.number ?? ''))
const invalid = ref<string | null>(null)
const error = ref<string | null>(null)
const busy = ref(false)
const result = ref<Checked | null | undefined>(undefined)

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'medium' })

async function check() {
  error.value = null
  const n = number.value.trim()
  invalid.value = !n ? 'Enter the number printed on the certificate.' : null
  if (invalid.value) return document.getElementById('number')?.focus()
  busy.value = true
  try {
    const { data, error: e } = await (await backend()).rpc('verify_certificate', { p_number: n })
    if (e) throw e
    result.value = (data as Checked | null) ?? null
  } catch (e) {
    console.warn('[verify]', e)
    error.value = 'Could not check the certificate. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  if (number.value) check()
})
</script>

<template>
  <div>
    <template v-if="result">
      <AuthHeading title="Certificate of completion" :description="`Awarded by ${result.workspace} through Sopee.`" />
      <dl class="mb-6 flex flex-col gap-3 text-[14px]" data-testid="verify-result">
        <div v-if="result.name" class="flex flex-col gap-0.5">
          <dt class="text-[12px] text-ink-4">Awarded to</dt>
          <dd class="font-medium text-ink-1">{{ result.name }}</dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-[12px] text-ink-4">Training</dt>
          <dd class="text-ink-1">{{ result.training }}</dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-[12px] text-ink-4">Completed</dt>
          <dd class="text-ink-1">{{ day(result.completedOn) }}</dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-[12px] text-ink-4">Certificate number</dt>
          <dd class="font-mono text-ink-1">{{ result.number }}</dd>
        </div>
      </dl>
      <UiButton class="w-full" @click="result = undefined; number = ''">Check another</UiButton>
    </template>

    <template v-else>
      <template v-if="result === null">
        <div class="mb-5 grid place-items-center"><CircleAlert class="size-6 text-warn" aria-hidden="true" /></div>
        <AuthHeading title="This certificate doesn’t exist" description="Check the number printed on the certificate. Some trainings don’t let anyone check their certificates." />
      </template>
      <AuthHeading v-else title="Check a certificate" description="Enter the number printed on a Sopee certificate of completion." />
      <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
      <form class="flex flex-col gap-5" novalidate @submit.prevent="check">
        <div>
          <label for="number" class="sp-auth-label">Certificate number</label>
          <input id="number" v-model="number" class="sp-field font-mono" inputmode="numeric" autocomplete="off" placeholder="0000-0000-0000" :aria-invalid="!!invalid" :aria-describedby="invalid ? 'number-error' : undefined" @input="invalid = null; result = undefined">
          <p v-if="invalid" id="number-error" class="mt-1.5 text-[12px] text-bad">{{ invalid }}</p>
        </div>
        <UiButton variant="primary" type="submit" class="w-full" :disabled="busy">{{ busy ? 'Checking…' : 'Check' }}</UiButton>
      </form>
    </template>
  </div>
</template>
