import type { LineEnds } from '@jbrowse/bandage-core/renderer/looseEnds'

export const DEFAULT_LINE_ENDS: LineEnds = 'tip'

export const LINE_ENDS_LABEL = 'Line ends'

export const LINE_ENDS: { value: LineEnds; label: string }[] = [
  {
    value: 'tip',
    label: 'tip where the sequence goes on outside the loaded region',
  },
  { value: 'stop', label: 'stop' },
]

export const LINE_ENDS_VALUES = LINE_ENDS.map(option => option.value)
