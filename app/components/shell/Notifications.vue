<script setup lang="ts">
import type { Component } from 'vue'
import { PhBell, PhBooks, PhChatCenteredText, PhGitPullRequest, PhGraduationCap } from '@phosphor-icons/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { bellLabel, notificationText, unreadBadge, type NotificationKind } from '#shared/notifications'
import type { Notice } from '~/composables/useNotifications'

/*
 * The bell at the right of the top bar and its panel. The count is unread ones, hidden at 0 and
 * "9+" above nine; the button says it in words and new ones are announced. The panel lists the
 * newest first, a dot on each unread one, with "Mark all as read" and "Only show unread"; opening
 * one marks it read and goes to it.
 */

const { items, unread, arrivals, error, load, mark, markAllRead, watchList } = useNotifications()
watchList()
const { timeAgo, calendarDay } = useFormat()
const { notify } = useToast()

const open = ref(false)
const onlyUnread = ref(false)
const shown = computed(() => (onlyUnread.value ? items.value.filter((n) => !n.readAt) : items.value))
watch(open, (o) => {
  if (o) void load()
})

// Each kind with the icon of the part of Sopee it opens
const ICON: Record<NotificationKind, Component> = {
  approval: PhGitPullRequest, changes_requested: PhGitPullRequest, outcome: PhGitPullRequest,
  decision: PhChatCenteredText, acknowledge: PhBooks, review_due: PhBooks, training: PhGraduationCap,
}
const text = (n: Notice) => notificationText(n, calendarDay)

function go(n: Notice) {
  open.value = false
  if (!n.readAt) void mark([n.id], true)
}
async function toggle(n: Notice) {
  const failed = await mark([n.id], !n.readAt)
  if (failed) notify(failed)
}
async function readAll() {
  const failed = await markAllRead()
  if (failed) notify(failed)
}

// New ones arriving while Sopee is open are said to screen readers; the count itself isn't read out
const announced = ref('')
watch(arrivals, () => {
  announced.value = `${unread.value} unread ${unread.value === 1 ? 'notification' : 'notifications'}`
})

const iconButton = 'relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-2 data-[state=open]:bg-surface-hover data-[state=open]:text-ink-2'
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger :class="iconButton" :aria-label="bellLabel(unread)" data-test="notifications">
      <PhBell :size="17" weight="bold" aria-hidden="true" />
      <span
        v-if="unread"
        class="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-bad px-1 text-[10px]/3 font-semibold text-white tabular-nums ring-2 ring-surface-app"
        aria-hidden="true"
      >{{ unreadBadge(unread) }}</span>
    </PopoverTrigger>
    <span class="sr-only" role="status">{{ announced }}</span>
    <PopoverPortal>
      <PopoverContent
        align="end" :side-offset="6" :collision-padding="8"
        class="z-50 flex max-h-[min(560px,calc(100dvh-80px))] w-[380px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-card bg-surface-card shadow-pop ring-[0.5px] ring-line-card"
      >
        <div class="flex items-center justify-between gap-3 border-b-[0.5px] border-line px-4 pt-3 pb-2.5">
          <h2 class="text-[14px]/5 font-medium text-ink-1">Notifications</h2>
          <button v-if="unread" type="button" class="cursor-pointer rounded-[5px] text-[12.5px] text-accent outline-offset-2 hover:underline" @click="readAll">Mark all as read</button>
        </div>
        <label v-if="items.length" class="flex items-center gap-2 border-b-[0.5px] border-line px-4 py-2 text-[12.5px] text-ink-2">
          <input v-model="onlyUnread" type="checkbox" class="size-3.5 shrink-0 accent-[var(--accent)]"> Only show unread
        </label>

        <p v-if="error && !items.length" class="px-4 py-6 text-[13px] text-ink-3" role="alert">{{ error }}</p>
        <UiEmpty
          v-else-if="!shown.length"
          :title="items.length ? 'No unread notifications' : 'You’re all caught up'"
          :body="items.length ? undefined : 'Sopee tells you here when something needs you: a change to approve, a version to read, a review coming due.'"
          class="!py-10"
        />
        <ul v-else class="sp-scroll min-h-0 flex-1" aria-label="Notifications, newest first">
          <li v-for="n in shown" :key="n.id" class="group/n relative flex gap-3 border-b-[0.5px] border-line px-4 py-3 last:border-b-0 hover:bg-surface-hover">
            <component :is="ICON[n.kind]" :size="16" weight="fill" class="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" />
            <NuxtLink :to="n.link" class="min-w-0 flex-1 outline-none after:absolute after:inset-0 focus-visible:after:rounded-[6px] focus-visible:after:ring-2 focus-visible:after:ring-accent" @click="go(n)">
              <span class="block text-[13px]/[18px] text-pretty" :class="n.readAt ? 'text-ink-2' : 'font-medium text-ink-1'">{{ text(n).line }}</span>
              <span v-if="text(n).more" class="mt-0.5 line-clamp-2 text-[12px]/4 text-ink-4">{{ text(n).more }}</span>
              <span class="mt-1 block text-[11.5px]/4 text-ink-4"><span v-if="!n.readAt" class="sr-only">Unread, </span>{{ timeAgo(n.createdAt) }}</span>
            </NuxtLink>
            <button
              type="button"
              class="relative z-10 -mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] hover:bg-surface-chip"
              :aria-label="n.readAt ? `Mark as unread: ${text(n).line}` : `Mark as read: ${text(n).line}`"
              :title="n.readAt ? 'Mark as unread' : 'Mark as read'"
              @click="toggle(n)"
            >
              <span class="size-2 rounded-full" :class="n.readAt ? 'opacity-0 ring-1 ring-line-strong group-hover/n:opacity-100 group-focus-within/n:opacity-100' : 'bg-accent'" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
