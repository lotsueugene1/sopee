import type { PickerOption } from '~/components/ui/Picker.vue'
import { initials } from '~/utils/workspace-map'

/** Who can own a document, as drop-down choices: everyone but viewers, with "You" beside the reader */
export function useOwnerOptions() {
  const { me, members } = useSopee()
  return computed<PickerOption[]>(() => members.value.filter((m) => m.access !== 'viewer')
    .map((m) => ({ value: m.id, label: m.name, hint: m.id === me.value?.id ? 'You' : undefined, initials: initials(m.name) })))
}
