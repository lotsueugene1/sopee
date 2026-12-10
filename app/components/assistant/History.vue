<script setup lang="ts">
import { PhDotsThree, PhMagnifyingGlass, PhNotePencil, PhPencilSimple, PhPushPin, PhPushPinSlash, PhSidebarSimple, PhTrash, PhX } from '@phosphor-icons/vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { groupConversations, type ConversationSummary } from '~/utils/assistant'

/**
 * The person's saved conversations: search, open, rename, pin and delete. Its header holds the
 * controls for the list itself: hide it (or close it, in the sheet on narrow screens) and start a
 * new conversation.
 */
const { inSheet = false } = defineProps<{ inSheet?: boolean }>()
const emit = defineEmits<{ new: []; hide: [] }>()
const { conversations, list, current, busy, rename, setPinned, remove, loadList } = useAssistant()

const query = ref('')
const groups = computed(() => {
  const q = query.value.trim().toLowerCase()
  return groupConversations(q ? conversations.value.filter((c) => c.title.toLowerCase().includes(q)) : conversations.value)
})

const renaming = ref<string | null>(null)
const name = ref('')
const nameInput = ref<HTMLInputElement[] | null>(null)
function startRename(c: ConversationSummary) {
  renaming.value = c.id
  name.value = c.title
  nextTick(() => nameInput.value?.[0]?.select())
}
function finishRename(save: boolean) {
  const id = renaming.value
  renaming.value = null
  if (save && id && name.value.trim()) rename(id, name.value)
}

// Kept after the dialog closes: it closes before it reports the confirmation
const deleting = ref<ConversationSummary | null>(null)
const confirmOpen = ref(false)
function askDelete(c: ConversationSummary) {
  deleting.value = c
  confirmOpen.value = true
}
async function confirmDelete() {
  const c = deleting.value
  if (!c) return
  const wasOpen = current.value?.id === c.id
  if (await remove(c.id) && wasOpen) navigateTo('/assistant')
}

onMounted(() => loadList())
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="flex flex-col gap-2 px-2 pt-2 pb-1">
      <div class="flex items-center justify-between">
        <UiButton icon size="sm" variant="ghost" :aria-label="inSheet ? 'Close' : 'Hide conversations'" :title="inSheet ? 'Close' : 'Hide conversations'" @click="emit('hide')">
          <PhX v-if="inSheet" aria-hidden="true" /><PhSidebarSimple v-else aria-hidden="true" />
        </UiButton>
        <UiButton icon size="sm" variant="ghost" aria-label="New conversation" title="New conversation" @click="emit('new')"><PhNotePencil aria-hidden="true" /></UiButton>
      </div>
      <div v-if="conversations.length > 6" class="flex items-center gap-2 rounded-[8px] border-[0.5px] border-line-field bg-surface-field px-2.5 shadow-well focus-within:border-line-strong">
        <PhMagnifyingGlass :size="13" class="shrink-0 text-ink-4" aria-hidden="true" />
        <input v-model="query" type="search" class="h-8 min-w-0 flex-1 bg-transparent text-[12.5px] text-ink-1 outline-none placeholder:text-ink-5" placeholder="Search conversations" aria-label="Search conversations">
      </div>
    </div>

    <nav class="sp-scroll min-h-0 flex-1 px-2 pb-3" aria-label="Conversations">
      <div v-if="!list.loaded" class="flex flex-col gap-2 px-2 pt-2" aria-hidden="true">
        <span v-for="n in 5" :key="n" class="h-3 animate-pulse rounded bg-surface-well motion-reduce:animate-none" :style="{ width: `${90 - n * 9}%` }" />
      </div>
      <p v-else-if="list.error" class="px-2 pt-2 text-[12.5px] text-ink-4">{{ list.error }}</p>
      <p v-else-if="!conversations.length" class="px-2 pt-2 text-[12.5px]/5 text-ink-4">Your conversations are saved here. Only you can see them.</p>
      <p v-else-if="!groups.length" class="px-2 pt-2 text-[12.5px] text-ink-4">No conversation matches “{{ query }}”.</p>

      <div v-for="g in groups" :key="g.label" class="mt-2 first:mt-0">
        <p class="sp-label px-2 pt-2 pb-1">{{ g.label }}</p>
        <ul class="flex flex-col">
          <li v-for="c in g.items" :key="c.id" class="group/item relative">
            <form v-if="renaming === c.id" class="px-0.5 py-0.5" @submit.prevent="finishRename(true)">
              <label :for="`rename-${c.id}`" class="sr-only">Conversation name</label>
              <input :id="`rename-${c.id}`" ref="nameInput" v-model="name" maxlength="200" class="h-8 w-full rounded-[7px] border-[0.5px] border-line-strong bg-surface-field px-2 text-[12.5px] text-ink-1 outline-none" @blur="finishRename(true)" @keydown.esc.prevent="finishRename(false)">
            </form>
            <template v-else>
              <NuxtLink
                :to="`/assistant/${c.id}`"
                class="flex h-8 items-center rounded-[7px] pr-8 pl-2 text-[12.5px] transition-colors"
                :class="current?.id === c.id ? 'bg-surface-hover text-ink-1' : 'text-ink-2 hover:bg-surface-hover hover:text-ink-1'"
                :aria-current="current?.id === c.id ? 'page' : undefined"
              >
                <PhPushPin v-if="c.pinned" :size="11" weight="fill" class="mr-1.5 shrink-0 text-ink-4" aria-label="Pinned" />
                <span class="truncate">{{ c.title || 'New conversation' }}</span>
              </NuxtLink>
              <DropdownMenuRoot>
                <DropdownMenuTrigger
                  class="absolute top-1 right-1 flex size-6 cursor-pointer items-center justify-center rounded-[6px] text-ink-4 opacity-0 transition-opacity group-hover/item:opacity-100 hover:bg-surface-chip hover:text-ink-1 focus-visible:opacity-100 data-[state=open]:opacity-100 max-lg:opacity-100"
                  :aria-label="`Options for ${c.title || 'conversation'}`"
                >
                  <PhDotsThree :size="16" weight="bold" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-44 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
                    <DropdownMenuItem class="sp-menu-item" @select="startRename(c)"><PhPencilSimple :size="14" aria-hidden="true" /> Rename</DropdownMenuItem>
                    <DropdownMenuItem class="sp-menu-item" @select="setPinned(c.id, !c.pinned)">
                      <component :is="c.pinned ? PhPushPinSlash : PhPushPin" :size="14" aria-hidden="true" /> {{ c.pinned ? 'Unpin' : 'Pin' }}
                    </DropdownMenuItem>
                    <DropdownMenuItem class="sp-menu-item !text-bad" :disabled="busy && current?.id === c.id" @select="askDelete(c)"><PhTrash :size="14" aria-hidden="true" /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
            </template>
          </li>
        </ul>
      </div>
    </nav>

    <UiConfirmDialog
      v-model:open="confirmOpen" danger confirm-label="Delete"
      title="Delete this conversation?"
      :description="`“${deleting?.title || 'New conversation'}” will be deleted for good. Change requests created from it stay as they are.`"
      @confirm="confirmDelete"
    />
  </div>
</template>
