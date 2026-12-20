import type { AudienceKind, MyTraining, TrainingMatrix, TrainingPage, TrainingPersonRecord, TrainingSummary } from '#shared/training'
import type { MemberRole } from '#shared/types/sopee'

export type AudienceLine =
  | { kind: Extract<AudienceKind, 'everyone'> }
  | { kind: Extract<AudienceKind, 'role'>; role: MemberRole }
  | { kind: Extract<AudienceKind, 'team'>; departmentId: string }
  | { kind: Extract<AudienceKind, 'person'>; userId: string }

export interface TrainingPatch { title?: string; description?: string; inOrder?: boolean; dueDays?: number | null; certificate?: boolean; certificateCheckable?: boolean; documentIds?: string[] }

/** Titles of trainings whose page has been read, for the breadcrumb */
export const useTrainingTitles = () => useState<Record<string, string>>('training:titles', () => ({}))

/** The reader's own assignments, kept for the sidebar's count; the lists and one training's page read as they open */
export function useTraining() {
  const sopee = useSopee()
  const mine = useState<MyTraining[] | null>('training:mine', () => null)
  const mineFor = useState<string | null>('training:mine-for', () => null)
  const titles = useTrainingTitles()
  /** Required and not finished: the sidebar's count */
  const open = computed(() => (mine.value ?? []).filter((t) => t.required && t.status !== 'completed').length)

  async function loadMine(force = false): Promise<string | null> {
    const id = sopee.orgId.value
    if (!id) return null
    if (!force && mineFor.value === id && mine.value) return null
    mineFor.value = id
    const { data, error } = await (await backend()).rpc('my_trainings', { p_org: id })
    if (mineFor.value !== id) return null
    if (error) return 'Couldn’t load your training.'
    mine.value = data as unknown as MyTraining[]
    return null
  }

  async function loadAll(): Promise<{ rows: TrainingSummary[] | null; error: string | null }> {
    const { data, error } = await (await backend()).rpc('workspace_trainings', { p_org: sopee.orgId.value! })
    return error ? { rows: null, error: 'Couldn’t load the trainings.' } : { rows: data as unknown as TrainingSummary[], error: null }
  }

  async function loadPage(id: string): Promise<{ page: TrainingPage | null; error: string | null }> {
    const { data, error } = await (await backend()).rpc('training_page', { p_training: id })
    if (error) return { page: null, error: 'Couldn’t load the training.' }
    const page = data as unknown as TrainingPage | null
    if (page) titles.value = { ...titles.value, [page.id]: page.title }
    return page && page.orgId === sopee.orgId.value ? { page, error: null } : { page: null, error: null }
  }

  async function loadMatrix(): Promise<{ matrix: TrainingMatrix | null; error: string | null }> {
    const { data, error } = await (await backend()).rpc('training_matrix', { p_org: sopee.orgId.value! })
    return error || !data ? { matrix: null, error: 'Couldn’t load everyone’s training.' } : { matrix: data as unknown as TrainingMatrix, error: null }
  }

  async function loadPerson(userId: string): Promise<{ record: TrainingPersonRecord | null; error: string | null }> {
    const { data, error } = await (await backend()).rpc('training_person', { p_org: sopee.orgId.value!, p_user: userId })
    return error || !data ? { record: null, error: 'Couldn’t load their training.' } : { record: data as unknown as TrainingPersonRecord, error: null }
  }

  async function call<T = { ok: true }>(path: string, body: Record<string, unknown>, fallback: string): Promise<{ error: string | null; data?: T }> {
    try {
      const data = await api<T>(path, { orgId: sopee.orgId.value, ...body })
      return { error: null, data }
    } catch (e) {
      return { error: apiError(e, fallback) }
    }
  }

  return {
    mine, open, loadMine, loadAll, loadPage, loadMatrix, loadPerson,
    create: (title: string) => call<{ id: string }>('/api/trainings', { title }, 'Could not create the training.'),
    save: (id: string, patch: TrainingPatch) => call(`/api/trainings/${id}/save`, { ...patch }, 'Could not save the training.'),
    publish: (id: string) => call(`/api/trainings/${id}/publish`, {}, 'Could not publish the training.'),
    archive: (id: string) => call(`/api/trainings/${id}/archive`, {}, 'Could not archive the training.'),
    restore: (id: string) => call(`/api/trainings/${id}/restore`, {}, 'Could not restore the training.'),
    remove: (id: string) => call(`/api/trainings/${id}/delete`, {}, 'Could not delete the training.'),
    assign: (id: string, lines: AudienceLine[], required: boolean) => call(`/api/trainings/${id}/assign`, { lines, required }, 'Could not assign the training.'),
    unassign: (id: string, audienceId: string) => call(`/api/trainings/${id}/unassign`, { audienceId }, 'Could not remove the assignment.'),
    allow: (id: string, documentId: string, userId: string, attempts: number) => call(`/api/trainings/${id}/quiz/allow`, { documentId, userId, attempts }, 'Could not give the attempts.'),
    async downloadCertificate(id: string): Promise<{ error: string | null }> {
      try {
        await downloadFile(`/api/trainings/certificates/${id}?orgId=${sopee.orgId.value}`)
        return { error: null }
      } catch (e) {
        return { error: apiError(e, 'Couldn’t download the certificate.') }
      }
    },
    remind: (id: string, userIds: string[], note: string) => call<{ reminded: number; asked: number }>(`/api/trainings/${id}/remind`, { userIds, note: note || undefined }, 'Couldn’t send the reminders.'),
  }
}
