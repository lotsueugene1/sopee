<script setup lang="ts">
import { PhCube, PhGearSix, PhUsers } from '@phosphor-icons/vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'

/** The workspace, first in the header trail. */
const { org, isAdmin, myAccess } = useSopee()
const ROLE_LINE = { owner: "You're the owner", admin: "You're an admin", approver: "You're an approver", viewer: 'You can view' } as const
const roleLine = computed(() => ROLE_LINE[myAccess.value])
const letter = computed(() => (org.value.name.trim()[0] ?? 'S').toUpperCase())

const item = 'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-ink-1'
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger
      class="group flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-[6px] text-left outline-offset-2"
      :aria-label="`${org.name} workspace menu`"
    >
      <span class="flex size-5 shrink-0 items-center justify-center rounded-[5px] border-[0.5px] border-line-strong bg-surface-chip text-[11px]/3.5 font-medium text-ink-1 shadow-tile">{{ letter }}</span>
      <span class="truncate text-[13px]/5 font-medium tracking-[-0.01em] text-ink-2 transition-colors group-hover:text-ink-1 group-data-[state=open]:text-ink-1">{{ org.name }}</span>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent align="start" :side-offset="6" :collision-padding="8" class="z-50 w-56 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
        <div class="flex items-center gap-2 px-2 py-2">
          <span class="flex size-6 shrink-0 items-center justify-center rounded-[6px] border-[0.5px] border-line-strong bg-surface-chip text-[12px] font-medium text-ink-1 shadow-tile">{{ letter }}</span>
          <span class="min-w-0">
            <span class="block truncate text-[13px]/4 font-medium text-ink-1">{{ org.name }}</span>
            <span class="block truncate text-[11px]/4 text-ink-4">{{ roleLine }}</span>
          </span>
        </div>
        <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
        <DropdownMenuItem :class="item" @select="navigateTo('/settings?tab=organization')">
          <PhGearSix :size="16" weight="fill" class="text-ink-3" aria-hidden="true" /> {{ isAdmin ? 'Organization settings' : 'Organization' }}
        </DropdownMenuItem>
        <DropdownMenuItem :class="item" @select="navigateTo('/settings?tab=members')">
          <PhUsers :size="16" weight="fill" class="text-ink-3" aria-hidden="true" /> Members
        </DropdownMenuItem>
        <DropdownMenuItem :class="item" @select="navigateTo('/integrations')">
          <PhCube :size="16" weight="fill" class="text-ink-3" aria-hidden="true" /> Integrations
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
