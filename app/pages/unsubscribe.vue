<script setup lang="ts">
import { CircleAlert } from 'lucide-vue-next'
import { NOTIFICATION_KINDS } from '#shared/notifications'

/*
 * Where an email's Unsubscribe link opens. Opening it changes nothing, so a link checker that
 * follows it can't unsubscribe anyone; the button sends the same POST a mail app's own unsubscribe
 * button makes. No sign-in needed: the link's token says whose emails these are.
 */
definePageMeta({ layout: 'auth' })
useHead({ title: 'Unsubscribe · Sopee' })

const route = useRoute()
const token = String(route.query.t ?? '')
const kind = NOTIFICATION_KINDS.find((k) => k.kind === route.query.kind) ?? null

interface Preview { org_name: string; email: boolean }
const preview = ref<Preview | null>(null)
const loading = ref(true)
const done = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
const about = (org: string) => `emails about “${kind?.label}” from ${org}`

onMounted(async () => {
  try {
    if (!kind || !token) return
    const { data, error: e } = await (await backend()).rpc('email_unsubscribe_preview', { p_token: token, p_kind: kind.kind })
    if (e) throw e
    preview.value = (data as Preview[] | null)?.[0] ?? null
  } catch (e) {
    console.warn('[unsubscribe]', e)
    error.value = 'Could not check this link. Check your connection and try again.'
  } finally {
    loading.value = false
  }
})

async function unsubscribe() {
  busy.value = true
  error.value = null
  try {
    await $fetch('/unsubscribe', {
      method: 'POST', query: { t: token, kind: kind!.kind },
      body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    done.value = true
  } catch (e: any) {
    error.value = e?.data?.statusMessage ?? 'Could not unsubscribe. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <p v-if="loading" class="text-center text-[14px] text-ink-4" role="status">Checking the link…</p>

    <template v-else-if="!preview || !kind">
      <div class="mb-5 grid place-items-center"><CircleAlert class="size-6 text-warn" aria-hidden="true" /></div>
      <AuthHeading title="This unsubscribe link isn’t valid" description="Check that the whole link was copied. You can also choose which emails you get in your account settings." />
      <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
      <UiButton class="w-full" to="/account#notifications">Notification settings</UiButton>
    </template>

    <template v-else-if="done || !preview.email">
      <AuthHeading
        :title="done ? 'You’re unsubscribed' : 'You’re already unsubscribed'"
        :description="`You won’t get ${about(preview.org_name)}. They still show under the bell in Sopee.`"
      />
      <UiButton class="w-full" to="/account#notifications">Notification settings</UiButton>
    </template>

    <template v-else>
      <AuthHeading title="Unsubscribe from these emails?" :description="`You’ll stop getting ${about(preview.org_name)}. They still show under the bell in Sopee.`" />
      <AuthNotice v-if="error" tone="bad">{{ error }}</AuthNotice>
      <UiButton variant="primary" class="w-full" :disabled="busy" @click="unsubscribe">{{ busy ? 'Unsubscribing…' : 'Unsubscribe' }}</UiButton>
    </template>
  </div>
</template>
