<script setup lang="ts">
definePageMeta({ layout: 'auth' })

const { signIn, signUp, enterDemo } = useAuth()
const demo = useRuntimeConfig().public.demo
const route = useRoute()
const next = computed(() => safeNext(route.query.next))
const mode = ref<'signin' | 'signup'>(route.query.signup === '1' ? 'signup' : 'signin')
useHead(() => ({ title: `${mode.value === 'signin' ? 'Sign in' : 'Create an account'} · Sopee` }))

const name = ref('')
const email = ref(typeof route.query.email === 'string' ? route.query.email : '')
const password = ref('')
const error = ref<string | null>(null)
const busy = ref(false)
const notice = computed(() => (route.query.reset === '1' ? 'Your password was changed. Sign in with the new one.' : null))

type Field = 'name' | 'email' | 'password'
const invalid = ref<Partial<Record<Field, string>>>({})
const shaking = ref<Field | null>(null)
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())

function check(): boolean {
  const e: Partial<Record<Field, string>> = {}
  if (mode.value === 'signup' && !name.value.trim()) e.name = 'Tell us your name.'
  if (!email.value.trim()) e.email = 'Enter your work email.'
  else if (!emailOk(email.value)) e.email = 'That email looks incomplete.'
  if (!password.value) e.password = 'Enter your password.'
  else if (mode.value === 'signup' && password.value.length < 8) e.password = 'Use at least 8 characters.'
  invalid.value = e
  const first = (['name', 'email', 'password'] as Field[]).find((f) => e[f])
  if (first) {
    shaking.value = null
    nextTick(() => {
      shaking.value = first
      document.getElementById(first)?.focus()
    })
  }
  return !first
}
const clear = (f: Field) => invalid.value[f] && (invalid.value = { ...invalid.value, [f]: undefined })

// Start where there's something to type
onMounted(() => document.getElementById(mode.value === 'signup' && !name.value ? 'name' : email.value ? 'password' : 'email')?.focus())

function switchMode(m: 'signin' | 'signup') {
  mode.value = m
  error.value = null
  invalid.value = {}
}

// The demo entrance, for someone who signed out of the demo or opened this page directly
const entering = ref(false)
async function openDemo() {
  error.value = null
  entering.value = true
  error.value = await enterDemo()
  entering.value = false
  if (!error.value) await navigateTo(next.value)
}

async function submit() {
  error.value = null
  if (!check()) return
  busy.value = true
  try {
    error.value = mode.value === 'signin' ? await signIn(email.value.trim(), password.value) : await signUp(name.value.trim(), email.value.trim(), password.value)
    if (!error.value) await navigateTo(next.value)
  } catch (e) {
    console.warn('[auth]', e)
    error.value = 'Could not reach the server. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
  <AuthHeading
    :title="mode === 'signin' ? 'Sign in' : 'Create your account'"
    :description="mode === 'signin' ? 'Welcome back. Sign in to see what changed.' : 'Turn your team’s decisions into procedures people can trust.'"
  />

  <AuthNotice v-if="notice && mode === 'signin'">{{ notice }}</AuthNotice>
  <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>

  <form class="flex flex-col gap-5" novalidate @submit.prevent="submit">
    <div v-if="mode === 'signup'">
      <label for="name" class="sp-auth-label">Name</label>
      <input id="name" v-model="name" class="sp-field" :class="shaking === 'name' && 'sp-shake'" autocomplete="name" placeholder="Alex Morgan" :aria-invalid="!!invalid.name" :aria-describedby="invalid.name ? 'name-error' : undefined" @input="clear('name')" @animationend="shaking = null">
      <p v-if="invalid.name" id="name-error" class="mt-1.5 text-[12px] text-bad">{{ invalid.name }}</p>
    </div>

    <div>
      <label for="email" class="sp-auth-label">Work email</label>
      <input id="email" v-model="email" type="email" class="sp-field" :class="shaking === 'email' && 'sp-shake'" autocomplete="email" placeholder="you@company.com" :aria-invalid="!!invalid.email" :aria-describedby="invalid.email ? 'email-error' : undefined" @input="clear('email')" @animationend="shaking = null">
      <p v-if="invalid.email" id="email-error" class="mt-1.5 text-[12px] text-bad">{{ invalid.email }}</p>
    </div>

    <div>
      <div class="mb-1.5 flex items-center justify-between">
        <label for="password" class="sp-auth-label !mb-0">Password</label>
        <NuxtLink v-if="mode === 'signin'" :to="{ path: '/forgot-password', query: email ? { email } : {} }" class="text-[12px] text-ink-4 hover:text-ink-1">Forgot password?</NuxtLink>
      </div>
      <AuthPasswordInput
        id="password" v-model="password" :class="shaking === 'password' && 'sp-shake'"
        :autocomplete="mode === 'signin' ? 'current-password' : 'new-password'" :aria-invalid="!!invalid.password"
        :aria-describedby="invalid.password ? 'password-error' : mode === 'signup' ? 'password-hint' : undefined" @input="clear('password')" @animationend="shaking = null"
      />
      <p v-if="invalid.password" id="password-error" class="mt-1.5 text-[12px] text-bad">{{ invalid.password }}</p>
      <p v-else-if="mode === 'signup'" id="password-hint" class="mt-1.5 text-[12px] text-ink-4">At least 8 characters.</p>
    </div>

    <UiButton variant="primary" type="submit" class="mt-1 w-full" :disabled="busy">
      <span v-if="busy" class="size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" aria-hidden="true" />
      {{ busy ? (mode === 'signin' ? 'Signing in…' : 'Creating your account…') : mode === 'signin' ? 'Sign in' : 'Create account' }}
    </UiButton>
  </form>

  <template v-if="demo && mode === 'signin'">
    <div class="my-5 flex items-center gap-3 text-[12px] text-ink-5" aria-hidden="true"><span class="h-px flex-1 bg-line" />or<span class="h-px flex-1 bg-line" /></div>
    <UiButton class="w-full" :disabled="entering" @click="openDemo">
      <span v-if="entering" class="size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" aria-hidden="true" />
      {{ entering ? 'Opening the demo…' : 'Explore the demo without signing in' }}
    </UiButton>
  </template>

  <p class="mt-6 text-center text-[13px] text-ink-4">
    <template v-if="mode === 'signin'">New to Sopee? <button type="button" class="font-medium text-ink-1 underline decoration-line-strong underline-offset-2 hover:decoration-ink-1" @click="switchMode('signup')">Create an account</button></template>
    <template v-else>Already have an account? <button type="button" class="font-medium text-ink-1 underline decoration-line-strong underline-offset-2 hover:decoration-ink-1" @click="switchMode('signin')">Sign in</button></template>
  </p>
  </div>
</template>
