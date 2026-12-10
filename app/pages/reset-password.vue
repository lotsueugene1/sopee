<script setup lang="ts">
import { CircleAlert } from 'lucide-vue-next'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Set a new password · Sopee' })

const { resetPassword, user, signOut } = useAuth()
const route = useRoute()
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''))
const password = ref('')
const confirm = ref('')
const invalid = ref<{ password?: string; confirm?: string }>({})
const error = ref<string | null>(null)
const busy = ref(false)

async function submit() {
  error.value = null
  const e: typeof invalid.value = {}
  if (password.value.length < 8) e.password = 'Use at least 8 characters.'
  if (!e.password && confirm.value !== password.value) e.confirm = 'The two passwords don’t match.'
  invalid.value = e
  if (e.password || e.confirm) return document.getElementById(e.password ? 'password' : 'confirm')?.focus()
  busy.value = true
  error.value = await resetPassword(token.value, password.value)
  busy.value = false
  if (error.value) return
  // A reset ends the old sessions; sign in fresh with the new password
  if (user.value) await signOut()
  await navigateTo({ path: '/login', query: { reset: '1' } })
}
</script>

<template>
  <div>
    <template v-if="!token">
      <div class="mb-5 grid place-items-center"><CircleAlert class="size-6 text-warn" aria-hidden="true" /></div>
      <AuthHeading title="This link is incomplete" description="Open the link from the email again, or request a new one." />
      <UiButton variant="primary" class="w-full" to="/forgot-password">Request a new link</UiButton>
    </template>

    <template v-else>
      <AuthHeading title="Set a new password" description="Choose a password you don’t use anywhere else." />
      <AuthNotice v-if="error" tone="bad">
        {{ error }}
        <NuxtLink v-if="/expired|used/.test(error)" to="/forgot-password" class="underline underline-offset-2">Request a new link</NuxtLink>
      </AuthNotice>
      <form class="flex flex-col gap-5" novalidate @submit.prevent="submit">
        <div>
          <label for="password" class="sp-auth-label">New password</label>
          <AuthPasswordInput id="password" v-model="password" autocomplete="new-password" :aria-invalid="!!invalid.password" :aria-describedby="invalid.password ? 'password-error' : 'password-hint'" @input="invalid.password = undefined" />
          <p v-if="invalid.password" id="password-error" class="mt-1.5 text-[12px] text-bad">{{ invalid.password }}</p>
          <p v-else id="password-hint" class="mt-1.5 text-[12px] text-ink-4">At least 8 characters.</p>
        </div>
        <div>
          <label for="confirm" class="sp-auth-label">Confirm new password</label>
          <AuthPasswordInput id="confirm" v-model="confirm" autocomplete="new-password" :aria-invalid="!!invalid.confirm" :aria-describedby="invalid.confirm ? 'confirm-error' : undefined" @input="invalid.confirm = undefined" />
          <p v-if="invalid.confirm" id="confirm-error" class="mt-1.5 text-[12px] text-bad">{{ invalid.confirm }}</p>
        </div>
        <UiButton variant="primary" type="submit" class="w-full" :disabled="busy">{{ busy ? 'Saving…' : 'Save new password' }}</UiButton>
      </form>
    </template>
  </div>
</template>
