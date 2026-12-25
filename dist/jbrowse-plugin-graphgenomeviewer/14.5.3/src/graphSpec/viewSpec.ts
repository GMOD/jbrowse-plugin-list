import { specWith } from './specPath'

import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'

// A track's spec as a view of its own opens on: the haplotypes the track
// cut, a bp cap that holds the window and the layout drawn, the track's own
// height left to the view's pane
export function viewSpecOf(
  spec: GraphSpec,
  {
    haplotypes,
    bp,
    mode,
  }: {
    haplotypes: readonly string[] | undefined
    bp: number
    mode: LayoutModeValue
  },
) {
  const {
    height: _track,
    heightMode: _mode,
    growMaxHeight: _grow,
    ...own
  } = spec
  return [
    { path: ['data', 'haplotypes'], value: haplotypes },
    { path: ['data', 'limits', 'bp'], value: bp },
    { path: ['layout', 'mode'], value: mode },
  ].reduce<GraphSpec>(
    (into, { path, value }) => specWith(into, path, value),
    own,
  )
}
