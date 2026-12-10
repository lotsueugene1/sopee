<script setup lang="ts">
import { Building2, MailQuestion } from 'lucide-vue-next'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Create your workspace · Sopee' })

const { createOrganization, memberships } = useSopee()
const { user, signOut } = useAuth()
const route = useRoute()
const adding = computed(() => route.query.new === '1' && !!memberships.value?.length)
const name = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

async function submit() {
  busy.value = true
  error.value = null
  const r = await createOrganization(name.value)
  busy.value = false
  if (r.error) error.value = r.error
  else await navigateTo('/')
}
</script>

<template>
  <div>
    <AuthHeading
      :title="adding ? 'Create another workspace' : 'Create your workspace'"
      description="A workspace holds your team’s SOPs, decisions and approval workflows."
    />
    <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
    <form class="flex flex-col gap-5" @submit.prevent="submit">
      <div>
        <label for="org" class="sp-auth-label">Company or team name</label>
        <input id="org" v-model="name" class="sp-field" placeholder="Acme Co." maxlength="120" autocomplete="organization" required>
      </div>
      <UiButton variant="primary" type="submit" class="w-full" :disabled="busy || !name.trim()">
        <Building2 aria-hidden="true" /> {{ busy ? 'Creating…' : 'Create workspace' }}
      </UiButton>
    </form>

    <div v-if="!adding" class="mt-6 flex gap-3 rounded-[10px] bg-surface-well p-3.5 text-[13px]/5 text-ink-3">
      <MailQuestion class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" />
      <p>Joining your team instead? Ask an admin to invite <span class="font-medium text-ink-1">{{ user?.email }}</span> from Settings → Members, then open the link they send you.</p>
    </div>
    <p class="mt-6 text-center text-[13px] text-ink-4">
      <NuxtLink v-if="adding" to="/" class="hover:text-ink-1">Back to your workspace</NuxtLink>
      <template v-else>Signed in as {{ user?.email }} · <button type="button" class="font-medium text-ink-1 underline decoration-line-strong underline-offset-2 hover:decoration-ink-1" @click="signOut">Sign out</button></template>
    </p>
  </div>
</template>
