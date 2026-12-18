import { readStoredJson, writeStorage } from '../storage'

import type { AlignmentZoom } from './proteinViewSpec'

const SETTINGS_KEY = 'proteinView-settings'

/**
 * The settings a Tune-menu toggle remembers for views opened later; every
 * other setting stays with its view. `zoomToBaseLevel` and `showHighlight` are
 * left out on purpose: they change what a click or a highlight does, and
 * carrying that from one session's view into another's leaves a reader
 * wondering why the same click does something different.
 */
export const PERSISTED_SETTINGS = [
  'showAlignment',
  'showProteinTracks',
  'showControls',
  'autoScrollAlignment',
  'compactTracks',
  'showAllFeatureTracks',
] as const

export type PersistedSetting = (typeof PERSISTED_SETTINGS)[number]

/** The one remembered setting that is not on or off: how the panel spends
 * its width */
export interface PersistedSettings extends Partial<
  Record<PersistedSetting, boolean>
> {
  alignmentZoom?: AlignmentZoom
}

function isAlignmentZoom(value: unknown): value is AlignmentZoom {
  return value === 'residues' || value === 'fit'
}

/**
 * A stored preference fills in only what the snapshot leaves unsaid. Comparing
 * against the property defaults instead, as this used to, cannot tell a spec
 * that declares the default value from one that says nothing, so a stored
 * `showAlignment: false` overrode a spec's explicit `true`. A re-hydrated
 * session snapshot names every setting it was saved with, so it keeps those;
 * one added since (`alignmentZoom`, for a session saved before it) takes the
 * reader's preference, which changes the panel's layout and no figure.
 */
export function withStoredSettings<T extends PersistedSettings>(
  snapshot: T,
  stored: PersistedSettings | undefined,
): T {
  if (!stored) {
    return snapshot
  }
  const filled = { ...snapshot }
  for (const key of PERSISTED_SETTINGS) {
    if (filled[key] === undefined && stored[key] !== undefined) {
      filled[key] = stored[key]
    }
  }
  if (filled.alignmentZoom === undefined && stored.alignmentZoom) {
    filled.alignmentZoom = stored.alignmentZoom
  }
  return filled
}

/**
 * The stored settings of the type each takes. Anything else in storage (an
 * older format, a hand edit) is dropped: copied into the snapshot it fails
 * MST's type check and the view never opens.
 */
export function readStoredSettings(): PersistedSettings | undefined {
  const stored: unknown = readStoredJson(SETTINGS_KEY)
  if (typeof stored !== 'object' || stored === null) {
    return undefined
  }
  const settings: PersistedSettings = {}
  for (const key of PERSISTED_SETTINGS) {
    const value: unknown = Reflect.get(stored, key)
    if (typeof value === 'boolean') {
      settings[key] = value
    }
  }
  const zoom: unknown = Reflect.get(stored, 'alignmentZoom')
  if (isAlignmentZoom(zoom)) {
    settings.alignmentZoom = zoom
  }
  return settings
}

/** Remembers one choice, leaving the other stored settings as they were. */
export function storeSetting<K extends keyof PersistedSettings>(
  key: K,
  value: NonNullable<PersistedSettings[K]>,
) {
  writeStorage(
    SETTINGS_KEY,
    JSON.stringify({ ...readStoredSettings(), [key]: value }),
  )
}
