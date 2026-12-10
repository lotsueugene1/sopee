<script setup lang="ts">
import { CircleAlert, UserPlus } from 'lucide-vue-next'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Join a workspace · Sopee' })

interface Preview { org_name: string; email: string; role: string; invited_by_name: string; status: string; expired: boolean }

const route = useRoute()
const token = String(route.params.token)
const { user, signOut } = useAuth()
const ws = useSopee()
const preview = ref<Preview | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const busy = ref(false)

const usable = computed(() => preview.value && preview.value.status === 'pending' && !preview.value.expired)
const wrongAccount = computed(() => !!user.value && !!preview.value && user.value.email.toLowerCase() !== preview.value.email.toLowerCase())
const here = computed(() => `/invite/${encodeURIComponent(token)}`)
const ROLE: Record<string, string> = { admin: 'an admin', approver: 'an approver', viewer: 'a viewer' }

onMounted(async () => {
  try {
    const { data, error: e } = await (await backend()).rpc('invitation_preview', { invite_token: token })
    if (e) throw e
    preview.value = (data as Preview[] | null)?.[0] ?? null
  } catch (e) {
    console.warn('[invite]', e)
    error.value = 'Could not load this invitation. Check your connection and try again.'
  } finally {
    loading.value = false
  }
})

async function accept() {
  busy.value = true
  error.value = null
  try {
    const { data, error: e } = await (await backend()).rpc('accept_invitation', { invite_token: token })
    if (e) {
      error.value = e.message ? e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.' : 'Could not accept the invitation.'
      return
    }
    localStorage.setItem('sopee:org', data as string)
    ws.reset()
    await navigateTo('/')
  } catch {
    error.value = 'Could not reach the server. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <p v-if="loading" class="text-center text-[14px] text-ink-4">Checking your invitation…</p>

    <template v-else-if="!preview || !usable">
      <div class="mb-5 grid place-items-center"><CircleAlert class="size-6 text-warn" aria-hidden="true" /></div>
      <AuthHeading
        :title="!preview ? 'This invitation link isn’t valid' : preview.status === 'accepted' ? 'This invitation was already used' : preview.status === 'revoked' ? 'This invitation was withdrawn' : 'This invitation has expired'"
        description="Ask the person who invited you to send a new link."
      />
      <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
    </template>

    <template v-else>
      <div class="mb-6 flex flex-col items-center gap-2 text-center">
        <p class="text-[14px] text-ink-3">{{ preview.invited_by_name || 'Someone' }} invited you to join</p>
        <h1 class="text-[22px]/7 font-semibold tracking-[-0.015em] text-ink-1">{{ preview.org_name }}</h1>
        <p class="rounded-full bg-surface-well px-2.5 py-1 text-[12px] text-ink-3">as {{ ROLE[preview.role] ?? preview.role }} · {{ preview.email }}</p>
      </div>

      <template v-if="!user">
        <UiButton variant="primary" class="w-full" :to="{ path: '/login', query: { next: here, email: preview.email, signup: '1' } }"><UserPlus aria-hidden="true" /> Create an account to join</UiButton>
        <p class="mt-6 text-center text-[13px] text-ink-4">Already have one? <NuxtLink :to="{ path: '/login', query: { next: here, email: preview.email } }" class="font-medium text-ink-1 underline decoration-line-strong underline-offset-2 hover:decoration-ink-1">Sign in</NuxtLink></p>
      </template>
      <template v-else-if="wrongAccount">
        <AuthNotice tone="warn">You’re signed in as {{ user.email }}, but this invitation is for {{ preview.email }}. Sign out, then sign in with that address.</AuthNotice>
        <UiButton class="w-full" @click="signOut">Sign out</UiButton>
      </template>
      <template v-else>
        <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
        <UiButton variant="primary" class="w-full" :disabled="busy" @click="accept">{{ busy ? 'Joining…' : `Join ${preview.org_name}` }}</UiButton>
      </template>
    </template>
  </div>
</template>
