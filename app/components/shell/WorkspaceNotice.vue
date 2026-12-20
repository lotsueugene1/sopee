<script setup lang="ts">
import { PhWarningCircle } from '@phosphor-icons/vue'

/*
 * Shown in place of every page of a workspace that couldn't be loaded: that, a way to try again,
 * and the reader's other workspaces to go to meanwhile.
 */
const sopee = useSopee()
// The workspace row comes in the same reads that failed; the list of the reader's workspaces knows its name
const name = computed(() => sopee.org.value.name || sopee.memberships.value?.find((m) => m.orgId === sopee.orgId.value)?.orgName || '')
const others = computed(() => (sopee.memberships.value ?? []).filter((m) => m.orgId !== sopee.orgId.value))
const title = computed(() => (name.value ? `Couldn’t load ${name.value}` : 'Couldn’t load your workspace'))
// The page it stands in for isn't shown, so it names the tab itself
useHead(() => ({ title: `${title.value} · Sopee` }))

const checking = ref(false)
async function again() {
  checking.value = true
  try {
    await sopee.ensureLoaded()
    // It loaded with no workspace left to open: start one, as signing in would
    if (sopee.status.value === 'ready' && !sopee.memberships.value?.length) await navigateTo('/onboarding')
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <UiEmpty :title="title" :body="sopee.loadError.value ?? undefined" class="min-h-full">
    <template #icon><PhWarningCircle :size="20" weight="fill" /></template>
    <div class="flex flex-col items-center gap-5">
      <UiButton :disabled="checking" @click="again">{{ checking ? 'Trying again…' : 'Try again' }}</UiButton>
      <nav v-if="others.length" aria-label="Your other workspaces" class="flex flex-col items-center gap-2">
        <p class="text-[12px] text-ink-4">Your other {{ others.length === 1 ? 'workspace' : 'workspaces' }}</p>
        <div class="flex flex-wrap justify-center gap-2">
          <UiButton v-for="m in others" :key="m.orgId" size="sm" @click="sopee.switchOrg(m.orgId)">Open {{ m.orgName }}</UiButton>
        </div>
      </nav>
    </div>
  </UiEmpty>
</template>
