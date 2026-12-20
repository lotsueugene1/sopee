<script setup lang="ts">
import { PhIdentificationBadge, PhPaintBrush, PhUserCircle } from '@phosphor-icons/vue'
import { BriefcaseBusiness, ChevronDown, KeyRound, LogOut, Mail, MonitorSmartphone, PencilLine, ShieldCheck, Users } from 'lucide-vue-next'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { THEMES } from '~/config/theme'
import type { Appearance } from '~/config/theme'
import { ACCESS_LABEL } from '~/utils/workspace-map'

/*
 * The signed-in person's own settings, opened from the account menu: their name, their password,
 * what they are in this workspace, which notifications also come by email, how Sopee looks for
 * them, and leaving the workspace. Laid out
 * like the app's panels (icon, label, value; editing opens in place). Title, team and access are
 * shown, not edited: decision authority rules can name titles and teams, so only owners and admins
 * set them (Settings → Members). Workspace settings stay under Settings in the sidebar.
 */
definePageMeta({ crumbs: [{ label: 'Your account' }] })
useHead({ title: 'Your account · Sopee' })

const sopee = useSopee()
const { me, org, isAdmin } = sopee
const { user, changePassword } = useAuth()
const { notify } = useToast()
const { theme, appearance, setTheme, setAppearance, forced } = useTheme()
const appearanceModel = computed({ get: () => appearance.value, set: (v: string) => setAppearance(v as Appearance) })

const ROW = 'sp-card-row flex items-center gap-2.5'
const ICON = 'size-4 shrink-0 text-ink-4'
const LABEL = 'mr-auto text-[13px] font-medium text-ink-1'
const VALUE = 'min-w-0 truncate text-[13px] text-ink-3'
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ')

// ── name ────────────────────────────────────────────────────────────────────────────────
const currentName = computed(() => me.value?.name || user.value?.name || '')
const email = computed(() => user.value?.email || me.value?.email || '')
const initials = computed(() => me.value?.initials || currentName.value.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())
const nameOpen = ref(false)
const name = ref(currentName.value)
watch([currentName, nameOpen], () => (name.value = currentName.value))
const nameDirty = computed(() => !!tidy(name.value) && tidy(name.value) !== currentName.value)
const savingName = ref(false)
async function saveName() {
  if (!nameDirty.value || savingName.value) return
  savingName.value = true
  const r = await sopee.renameMe(tidy(name.value))
  savingName.value = false
  notify(r.error ?? 'Name changed')
  if (!r.error) nameOpen.value = false
}

// ── password ────────────────────────────────────────────────────────────────────────────
const pwOpen = ref(false)
const pw = reactive({ current: '', next: '', confirm: '', signOutOthers: true, error: '', busy: false })
watch(pwOpen, () => Object.assign(pw, { current: '', next: '', confirm: '', error: '' }))
const pwReady = computed(() => !!pw.current && !!pw.next && !!pw.confirm)
async function savePassword() {
  pw.error = ''
  if (pw.next.length < 8) return (pw.error = 'Use at least 8 characters for your new password.')
  if (pw.next !== pw.confirm) return (pw.error = 'The new passwords don’t match.')
  if (pw.next === pw.current) return (pw.error = 'Choose a password different from your current one.')
  pw.busy = true
  const e = await changePassword(pw.current, pw.next, pw.signOutOthers)
  pw.busy = false
  if (e) return (pw.error = e)
  notify(pw.signOutOthers ? 'Password changed. You’re signed out on other devices' : 'Password changed')
  pwOpen.value = false
}

// ── leave ───────────────────────────────────────────────────────────────────────────────
const confirmLeave = ref(false)
const myWaits = computed(() => waitingOnPerson(sopee.revisions.value, sopee.me.value?.id).map((r) => r.ref))
async function leave() {
  const r = await sopee.leaveWorkspace()
  if (r.error) return notify(r.error)
  await navigateTo('/')
}
</script>

<template>
  <div class="mx-auto flex min-h-full w-full max-w-[720px] flex-col gap-5 px-5 pt-5 pb-16 sm:px-10 lg:pt-9">
    <UiPageHeader title="Your account" description="Your name, your password, your notifications, and how Sopee looks for you. Workspace settings are under Settings." />

    <UiTray :icon="PhUserCircle" title="Profile">
      <div class="sp-card-row flex items-center gap-3">
        <UiAvatar :initials="initials" :size="40" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink-1">{{ currentName || 'You' }}</p>
          <p class="truncate text-[12.5px] text-ink-4">{{ email }}</p>
        </div>
      </div>

      <CollapsibleRoot v-model:open="nameOpen" class="sp-card-row">
        <CollapsibleTrigger class="group flex w-full items-center gap-2.5 text-left">
          <PencilLine :class="ICON" aria-hidden="true" />
          <span :class="LABEL">Name</span>
          <span :class="VALUE">{{ currentName }}</span>
          <ChevronDown class="size-4 shrink-0 text-ink-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent class="overflow-hidden">
          <form class="mt-3 flex flex-col gap-2 pl-[26px]" @submit.prevent="saveName">
            <label for="profile-name" class="sr-only">Name</label>
            <div class="flex flex-wrap items-center gap-2">
              <input id="profile-name" v-model="name" class="sp-field min-w-0 flex-1 basis-56" maxlength="80" required autocomplete="name">
              <UiButton type="button" variant="ghost" @click="nameOpen = false">Cancel</UiButton>
              <UiButton variant="primary" type="submit" :disabled="!nameDirty || savingName">{{ savingName ? 'Saving…' : 'Save' }}</UiButton>
            </div>
            <p class="text-[12px]/[18px] text-ink-4">How you appear in every workspace you’re in. Sign-offs you’ve already given keep the name you signed with.</p>
          </form>
        </CollapsibleContent>
      </CollapsibleRoot>

      <div :class="ROW">
        <Mail :class="ICON" aria-hidden="true" />
        <span :class="LABEL">Email</span>
        <span :class="VALUE">{{ email || '—' }}</span>
      </div>

      <CollapsibleRoot v-model:open="pwOpen" class="sp-card-row">
        <CollapsibleTrigger class="group flex w-full items-center gap-2.5 text-left">
          <KeyRound :class="ICON" aria-hidden="true" />
          <span :class="LABEL">Password</span>
          <span :class="VALUE">Change</span>
          <ChevronDown class="size-4 shrink-0 text-ink-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent class="overflow-hidden">
          <form class="mt-3 flex max-w-sm flex-col gap-3 pl-[26px]" @submit.prevent="savePassword">
            <div class="flex flex-col gap-1.5">
              <label for="pw-current" class="text-[12px] font-medium text-ink-2">Current password</label>
              <input id="pw-current" v-model="pw.current" type="password" class="sp-field" autocomplete="current-password" required>
            </div>
            <div class="flex flex-col gap-1.5">
              <label for="pw-next" class="text-[12px] font-medium text-ink-2">New password <span class="font-normal text-ink-4">· at least 8 characters</span></label>
              <input id="pw-next" v-model="pw.next" type="password" class="sp-field" autocomplete="new-password" minlength="8" required>
            </div>
            <div class="flex flex-col gap-1.5">
              <label for="pw-confirm" class="text-[12px] font-medium text-ink-2">Confirm new password</label>
              <input id="pw-confirm" v-model="pw.confirm" type="password" class="sp-field" autocomplete="new-password" required>
            </div>
            <label class="flex items-center gap-2 text-[12.5px] text-ink-2">
              <input v-model="pw.signOutOthers" type="checkbox" class="size-3.5 shrink-0 accent-[var(--accent)]"> Sign out on my other devices
            </label>
            <p v-if="pw.error" class="text-[12.5px] text-bad" role="alert">{{ pw.error }}</p>
            <div class="flex justify-end gap-2">
              <UiButton type="button" variant="ghost" @click="pwOpen = false">Cancel</UiButton>
              <UiButton variant="primary" type="submit" :disabled="!pwReady || pw.busy">{{ pw.busy ? 'Changing…' : 'Change password' }}</UiButton>
            </div>
          </form>
        </CollapsibleContent>
      </CollapsibleRoot>
    </UiTray>

    <UiTray v-if="me" :icon="PhIdentificationBadge" :title="`In ${org.name}`">
      <template v-if="isAdmin" #actions>
        <UiButton size="sm" variant="ghost" to="/settings?tab=members">Edit in Members</UiButton>
      </template>
      <div :class="ROW">
        <BriefcaseBusiness :class="ICON" aria-hidden="true" />
        <span :class="LABEL">Job title</span>
        <span :class="VALUE">{{ me.role || 'None' }}</span>
      </div>
      <div :class="ROW">
        <Users :class="ICON" aria-hidden="true" />
        <span :class="LABEL">Team</span>
        <UiPill v-if="me.team">{{ me.team }}</UiPill>
        <span v-else :class="VALUE">None</span>
      </div>
      <div :class="ROW">
        <ShieldCheck :class="ICON" aria-hidden="true" />
        <span :class="LABEL">Access</span>
        <UiPill :tone="me.access === 'owner' || me.access === 'admin' ? 'accent' : 'neutral'">{{ ACCESS_LABEL[me.access] }}</UiPill>
      </div>
      <p class="sp-card-row text-[12px]/[18px] text-ink-4">
        {{ isAdmin ? 'You can change these for anyone, yourself included, in Members.' : 'Only owners and admins can change these.' }}
        Decision authority rules can name job titles and teams, so these can decide what you’re allowed to decide.
      </p>
      <div v-if="me.access !== 'owner'" :class="ROW">
        <LogOut :class="ICON" aria-hidden="true" />
        <span :class="LABEL">Leave {{ org.name }}</span>
        <UiButton size="sm" variant="ghost" @click="confirmLeave = true">Leave</UiButton>
      </div>
    </UiTray>

    <AccountNotificationSettings v-if="me" />

    <UiTray :icon="PhPaintBrush" title="Appearance" meta="On this device">
      <div :class="ROW">
        <MonitorSmartphone :class="ICON" aria-hidden="true" />
        <span :class="LABEL">Mode</span>
        <UiFilterPills v-if="!forced" v-model="appearanceModel" label="Mode" :options="[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]" />
        <span v-else :class="VALUE">Set by the {{ THEMES.find((t) => t.id === theme)?.name }} theme</span>
      </div>
      <div class="sp-card-row">
        <p class="mb-1.5 text-[13px] font-medium text-ink-1">Theme</p>
        <div class="grid gap-0.5 sm:grid-cols-2" role="radiogroup" aria-label="Theme">
          <button
            v-for="t in THEMES" :key="t.id" type="button" role="radio" :aria-checked="theme === t.id"
            class="flex h-9 items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink-1"
            :class="theme === t.id && 'bg-surface-hover text-ink-1'" @click="setTheme(t.id)"
          >
            <span class="flex shrink-0" aria-hidden="true">
              <span class="size-4 rounded-full ring-1 ring-line-control" :style="{ background: t.swatch[0] }" />
              <span class="-ml-1.5 size-4 rounded-full ring-1 ring-line-control" :style="{ background: t.swatch[2] }" />
            </span>
            <span class="flex-1 truncate">{{ t.name }}</span>
            <span class="text-[11.5px] text-ink-4">{{ t.forces ? `${t.forces[0]!.toUpperCase()}${t.forces.slice(1)} only` : 'Light and dark' }}</span>
            <span class="size-1.5 shrink-0 rounded-full" :class="theme === t.id ? 'bg-accent' : 'bg-transparent'" />
          </button>
        </div>
      </div>
    </UiTray>

    <UiConfirmDialog
      v-model:open="confirmLeave" danger confirm-label="Leave"
      :title="`Leave ${org.name}?`" description="You lose access right away. Approvals you gave stay in the history, and an admin can invite you back."
      @confirm="leave"
    >
      <p v-if="myWaits.length">{{ handOnNote(myWaits, 'your') }}</p>
    </UiConfirmDialog>
  </div>
</template>
