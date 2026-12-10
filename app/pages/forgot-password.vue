<script setup lang="ts">
import { MailCheck } from 'lucide-vue-next'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Reset your password · Sopee' })

const { requestPasswordReset } = useAuth()
const route = useRoute()
const email = ref(typeof route.query.email === 'string' ? route.query.email : '')
const invalid = ref<string | null>(null)
const error = ref<string | null>(null)
const busy = ref(false)
const sentTo = ref<string | null>(null)
const isDev = import.meta.dev

async function submit() {
  error.value = null
  invalid.value = !email.value.trim() ? 'Enter your work email.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()) ? 'That email looks incomplete.' : null
  if (invalid.value) return document.getElementById('email')?.focus()
  busy.value = true
  error.value = await requestPasswordReset(email.value.trim())
  busy.value = false
  if (!error.value) sentTo.value = email.value.trim()
}
</script>

<template>
  <div>
    <template v-if="sentTo">
      <div class="mb-5 grid place-items-center"><span class="grid size-11 place-items-center rounded-full bg-surface-well"><MailCheck class="size-5 text-ink-2" aria-hidden="true" /></span></div>
      <AuthHeading title="Check your email" :description="`If there’s an account for ${sentTo}, a link to set a new password is on its way. It works for one hour.`" />
      <AuthNotice v-if="isDev" tone="warn">Local stack: emails arrive in Mailpit at <a href="http://localhost:8025" target="_blank" rel="noopener" class="underline underline-offset-2">localhost:8025</a>.</AuthNotice>
      <UiButton class="w-full" @click="sentTo = null">Use a different email</UiButton>
    </template>

    <template v-else>
      <AuthHeading title="Reset your password" description="Enter the email you sign in with and we’ll send you a link to set a new password." />
      <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
      <form class="flex flex-col gap-5" novalidate @submit.prevent="submit">
        <div>
          <label for="email" class="sp-auth-label">Work email</label>
          <input id="email" v-model="email" type="email" class="sp-field" autocomplete="email" placeholder="you@company.com" :aria-invalid="!!invalid" :aria-describedby="invalid ? 'email-error' : undefined" @input="invalid = null">
          <p v-if="invalid" id="email-error" class="mt-1.5 text-[12px] text-bad">{{ invalid }}</p>
        </div>
        <UiButton variant="primary" type="submit" class="w-full" :disabled="busy">{{ busy ? 'Sending…' : 'Send reset link' }}</UiButton>
      </form>
    </template>

    <p class="mt-6 text-center text-[13px] text-ink-4">
      Remembered it? <NuxtLink :to="{ path: '/login', query: email ? { email } : {} }" class="font-medium text-ink-1 underline decoration-line-strong underline-offset-2 hover:decoration-ink-1">Back to sign in</NuxtLink>
    </p>
  </div>
</template>
