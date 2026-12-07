import { TRACK_FIT_LABELS } from '@jbrowse/bandage-core/trackFit'

import type { TrackFit } from '@jbrowse/bandage-core/trackFit'

export type Frame = 'cut' | 'view'

export const FRAME_VALUES: Frame[] = ['view', 'cut']

export const DEFAULT_FRAME: Frame = 'view'

export interface TrackSizing {
  fit: TrackFit
  frame?: Frame
  label: string
  helpText?: string
}

// The track menu's sizings: its height mode, and under `fit` what the graph
// is scaled to
export const TRACK_SIZINGS: TrackSizing[] = [
  {
    fit: 'fit',
    frame: 'view',
    label: 'Fit graph around the view to track',
    helpText:
      'The reference in view and every variant that touches it fit the track, with some of the graph on either side; the scale changes smoothly as you pan, and the rest runs on past the track edges',
  },
  {
    fit: 'fit',
    frame: 'cut',
    label: 'Fit whole loaded graph to track height',
    helpText:
      'All of the graph loaded around the view fits the track height, at one scale while you pan inside it',
  },
  { fit: 'grow', label: TRACK_FIT_LABELS.grow },
  { fit: 'fixed', label: TRACK_FIT_LABELS.fixed },
]
