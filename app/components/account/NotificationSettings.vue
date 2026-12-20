<script setup lang="ts">
import { PhBell } from '@phosphor-icons/vue'
import { NOTIFICATION_KINDS, type NotificationKind } from '#shared/notifications'

/*
 * Which notifications also come by email, for the signed-in person in this workspace. The list
 * under the bell is always on; email is on for each kind until turned off. Each change saves at
 * once and goes back if it can't be saved. Every email's Unsubscribe link turns its kind off here.
 */
const sopee = useSopee()
const { org } = sopee
const { user } = useAuth()
const { notify } = useToast()

const allOn = () => Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.kind, true])) as Record<NotificationKind, boolean>
const email = ref(allOn())
const loaded = ref(false)

async function load() {
  const orgId = sopee.orgId.value
  if (!orgId) return
  loaded.value = false
  const { data, error } = await (await backend()).from('notification_setting').select('kind, email').eq('org_id', orgId)
  if (orgId !== sopee.orgId.value) return
  if (error) return notify('Could not load your notification settings.')
  const next = allOn()
  for (const row of data ?? []) if (row.kind in next) next[row.kind as NotificationKind] = row.email
  email.value = next
  loaded.value = true
}
onMounted(load)
watch(() => sopee.orgId.value, load)

async function set(kind: NotificationKind, value: boolean) {
  email.value[kind] = value
  const { error } = await (await backend()).from('notification_setting')
    .upsert({ org_id: sopee.orgId.value!, user_id: user.value!.id, kind, email: value, updated_at: new Date().toISOString() }, { onConflict: 'user_id,org_id,kind' })
  if (error) {
    email.value[kind] = !value
    notify('Could not save that setting. Try again.')
  }
}
</script>

<template>
  <UiTray id="notifications" :icon="PhBell" title="Notifications" :meta="`In ${org.name}`" class="scroll-mt-5">
    <p class="sp-card-row text-[12px]/[18px] text-ink-4">
      Sopee always lists them under the bell. Choose which also come by email, five minutes later if you haven’t read them by then.
      Reminders of what’s still waiting on you come the same way.
    </p>
    <div class="sp-card-row flex items-center gap-3 py-1.5 text-[11.5px] font-medium text-ink-4" aria-hidden="true">
      <span class="mr-auto">Notification</span>
      <span class="w-12 shrink-0 text-center">Email</span>
    </div>
    <div v-for="k in NOTIFICATION_KINDS" :key="k.kind" class="sp-card-row flex items-center gap-3">
      <div class="mr-auto min-w-0">
        <p class="text-[13px] font-medium text-ink-1">{{ k.label }}</p>
        <p :id="`notify-hint-${k.kind}`" class="text-[11.5px]/4 text-ink-4">{{ k.hint }}</p>
      </div>
      <span class="flex w-12 shrink-0 justify-center">
        <input
          type="checkbox" class="size-3.5 shrink-0 accent-[var(--accent)]" :checked="email[k.kind]" :disabled="!loaded"
          :aria-label="`Email: ${k.label}`" :aria-describedby="`notify-hint-${k.kind}`"
          @change="set(k.kind, ($event.target as HTMLInputElement).checked)"
        >
      </span>
    </div>
  </UiTray>
</template>
