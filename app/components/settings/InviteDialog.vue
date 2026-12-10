<script setup lang="ts">
import { Check, Copy, Link2 } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import type { MemberRole } from '#shared/types/sopee'

/*
 * Creates an invitation and hands back a one-person link. Sopee doesn't send the email itself
 * until a sending domain is set up, so the link is the invitation: it only works when the
 * person signs in with the address it was made for, and it expires in 14 days.
 */
const open = defineModel<boolean>('open', { default: false })
const sopee = useSopee()

type Access = Exclude<MemberRole, 'owner'>
const ROLES: { value: Access; label: string; hint: string }[] = [
  { value: 'approver', label: 'Approver', hint: 'Reviews and approves changes routed to them' },
  { value: 'admin', label: 'Admin', hint: 'Also manages members, workflows and integrations' },
  { value: 'viewer', label: 'Viewer', hint: 'Reads SOPs and history; can’t approve' },
]

const email = ref('')
const access = ref<Access>('approver')
const error = ref<string | null>(null)
const sending = ref(false)
const link = ref<string | null>(null)
const copied = ref(false)

watch(open, (v) => {
  if (!v) return
  email.value = ''
  access.value = 'approver'
  error.value = null
  link.value = null
  copied.value = false
})

const validEmail = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()))
const alreadyMember = computed(() => sopee.members.value.some((m) => m.email.toLowerCase() === email.value.trim().toLowerCase()))

async function submit() {
  if (!validEmail.value || alreadyMember.value || sending.value) return
  sending.value = true
  error.value = null
  const r = await sopee.invite(email.value, access.value)
  sending.value = false
  if (r.error || !r.token) {
    error.value = r.error ?? 'Could not create the invitation.'
    return
  }
  link.value = `${window.location.origin}/invite/${r.token}`
}

async function copy() {
  if (!link.value) return
  await navigator.clipboard.writeText(link.value)
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row">
          <DialogTitle class="text-[15px] font-semibold text-ink-1">{{ link ? 'Invitation ready' : `Invite someone to ${sopee.org.value.name}` }}</DialogTitle>
          <DialogDescription class="mt-0.5 text-[12px] text-ink-4">
            {{ link ? `Send this link to ${email.trim()}. It works once, for that address, for 14 days.` : 'They get a link that joins them to this workspace when they sign in with this email.' }}
          </DialogDescription>
        </div>

        <div v-if="link" class="p-4">
          <div class="flex items-center gap-2 rounded-[8px] bg-surface-well px-3 py-2 ring-[0.5px] ring-line-card">
            <Link2 class="size-3.5 shrink-0 text-ink-4" aria-hidden="true" />
            <input :value="link" readonly class="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-ink-2 outline-none" aria-label="Invitation link" @focus="($event.target as HTMLInputElement).select()">
          </div>
          <div class="sp-card-foot -mx-4 -mb-4 mt-4 flex justify-end gap-2">
            <DialogClose as-child><UiButton>Done</UiButton></DialogClose>
            <UiButton variant="primary" @click="copy"><component :is="copied ? Check : Copy" aria-hidden="true" /> {{ copied ? 'Copied' : 'Copy link' }}</UiButton>
          </div>
        </div>

        <form v-else @submit.prevent="submit">
          <div class="flex flex-col gap-4 p-4">
            <div>
              <label for="invite-email" class="mb-1.5 block text-[12px] font-medium text-ink-2">Work email</label>
              <input id="invite-email" v-model="email" type="email" required autocomplete="off" class="sp-field" placeholder="name@company.com">
              <p v-if="alreadyMember" class="mt-1 text-[12px] text-warn">That person is already a member.</p>
            </div>
            <fieldset>
              <legend class="mb-1.5 text-[12px] font-medium text-ink-2">Role</legend>
              <div class="flex flex-col gap-1">
                <label v-for="r in ROLES" :key="r.value" class="flex cursor-pointer items-start gap-2.5 rounded-[8px] px-2.5 py-2 ring-[0.5px] ring-line-card hover:bg-surface-hover" :class="access === r.value && '!ring-[1.5px] !ring-accent'">
                  <input v-model="access" type="radio" name="invite-role" :value="r.value" class="mt-0.5 accent-[var(--accent)]">
                  <span><span class="block text-[13px] font-medium text-ink-1">{{ r.label }}</span><span class="block text-[12px] text-ink-4">{{ r.hint }}</span></span>
                </label>
              </div>
            </fieldset>
            <p v-if="error" class="text-[12px] text-bad" role="alert">{{ error }}</p>
          </div>
          <div class="sp-card-foot flex justify-end gap-2">
            <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
            <UiButton variant="primary" type="submit" :disabled="!validEmail || alreadyMember || sending">{{ sending ? 'Creating…' : 'Create invitation' }}</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
