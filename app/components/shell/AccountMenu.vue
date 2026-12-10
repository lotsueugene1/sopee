<script setup lang="ts">
import { PhCaretUpDown, PhDesktop, PhMoon, PhSignIn, PhSignOut, PhSun, PhUserCircle } from '@phosphor-icons/vue'
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger,
} from 'reka-ui'
import type { Appearance } from '~/composables/useTheme'

/** `sidebar`: the full row at the foot of the sidebar. `avatar`: just the picture, for the collapsed rail. */
const { display = 'sidebar' } = defineProps<{ display?: 'sidebar' | 'avatar' }>()

const { user, signOut } = useAuth()
const { appearance, setAppearance, forced } = useTheme()
const { currentUser } = useSopee()

const name = computed(() => user.value?.name || currentUser.value.name || 'Signed out')
const email = computed(() => user.value?.email ?? '')
const initials = computed(() => name.value.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())

const appearanceModel = computed({
  get: () => appearance.value,
  set: (v: string) => setAppearance(v as Appearance),
})
const APPEARANCES = [
  { v: 'light', l: 'Light', i: PhSun },
  { v: 'dark', l: 'Dark', i: PhMoon },
  { v: 'system', l: 'System', i: PhDesktop },
]

const item = 'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-ink-1'
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger
      v-if="display === 'sidebar'"
      class="group flex w-full min-w-0 cursor-pointer items-center gap-2 px-3.5 py-3 text-left transition-colors -outline-offset-2 hover:bg-surface-hover data-[state=open]:bg-surface-raised"
      :aria-label="`Account menu for ${name}`"
    >
      <UiAvatar :initials="initials" :size="28" />
      <span class="flex min-w-0 flex-1 flex-col text-[13px]/4 font-medium">
        <span class="truncate tracking-[-0.01em] text-ink-1">{{ name }}</span>
        <span v-if="email" class="truncate text-[12px]/4 font-normal tracking-[-0.005em] text-ink-4">{{ email }}</span>
      </span>
      <PhCaretUpDown :size="16" weight="bold" class="shrink-0 text-ink-4 transition-colors group-hover:text-ink-3 group-data-[state=open]:text-ink-3" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuTrigger
      v-else
      class="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] transition-colors hover:bg-surface-hover data-[state=open]:bg-surface-raised"
      :aria-label="`Account menu for ${name}`"
    >
      <UiAvatar :initials="initials" :size="28" />
    </DropdownMenuTrigger>

    <DropdownMenuPortal>
      <DropdownMenuContent
        :side="display === 'sidebar' ? 'top' : 'right'"
        :align="display === 'sidebar' ? 'start' : 'end'"
        :side-offset="6"
        :collision-padding="8"
        class="z-50 w-[220px] rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card"
      >
        <div class="px-2 py-2">
          <p class="truncate text-[13px] font-medium text-ink-1">{{ name }}</p>
          <p v-if="email" class="truncate text-[12px] text-ink-4">{{ email }}</p>
        </div>
        <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
        <DropdownMenuLabel class="sp-label px-2 pt-1 pb-1">Appearance</DropdownMenuLabel>
        <DropdownMenuRadioGroup v-model="appearanceModel">
          <DropdownMenuRadioItem v-for="opt in APPEARANCES" :key="opt.v" :value="opt.v" :disabled="!!forced" :class="[item, 'data-[disabled]:opacity-40']">
            <component :is="opt.i" :size="16" weight="fill" class="text-ink-3" aria-hidden="true" />
            <span class="flex-1">{{ opt.l }}</span>
            <span v-if="appearance === opt.v" class="size-1.5 rounded-full bg-accent" />
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <p v-if="forced" class="px-2 pb-1 text-[11px] text-ink-4">Set by the current theme</p>
        <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
        <DropdownMenuItem v-if="user" :class="item" @select="navigateTo('/account')">
          <PhUserCircle :size="16" weight="fill" class="text-ink-3" aria-hidden="true" /> Your account
        </DropdownMenuItem>
        <DropdownMenuItem v-if="user" :class="item" @select="signOut()">
          <PhSignOut :size="16" weight="fill" class="text-ink-3" aria-hidden="true" /> Sign out
        </DropdownMenuItem>
        <DropdownMenuItem v-else :class="item" @select="navigateTo('/login')">
          <PhSignIn :size="16" weight="fill" class="text-ink-3" aria-hidden="true" /> Sign in
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
