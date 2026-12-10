import type { DocVersion } from '#shared/types/sopee'
import { labelDay } from './format'

/*
 * SOP versions are labelled by the day they were published (see the migration that adds
 * document_version.label). A version can take effect on another day, so "the latest version" and
 * "the version in force today" are not always the same one.
 */

/** The version in force on `today` (YYYY-MM-DD): the newest one whose effective day has come. */
export function versionInForce(versions: DocVersion[], today: string): DocVersion | undefined {
  return versions.find((v) => v.effectiveOn <= today) // versions are newest first
}

/**
 * How to describe when something takes effect, or null when it's simply the day it was published.
 * `publishedDay` is null for a change that isn't published yet.
 */
export function effectiveNote(effectiveOn: string | null | undefined, publishedDay: string | null, today: string, fmt: (day: string) => string): string | null {
  if (!effectiveOn || effectiveOn === publishedDay) return null
  return effectiveOn > today ? `Takes effect ${fmt(effectiveOn)}` : `Effective ${fmt(effectiveOn)}`
}

export const versionDay = (v: DocVersion) => labelDay(v.label)
