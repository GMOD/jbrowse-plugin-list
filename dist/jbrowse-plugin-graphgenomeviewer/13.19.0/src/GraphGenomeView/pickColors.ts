import { pathOrigin } from '@jbrowse/bandage-core/pathAnchoring'
import { abgrHex } from '@jbrowse/bandage-core/renderer/colorBits'
import {
  encodingStops,
  resolveEncoding,
} from '@jbrowse/bandage-core/walkEncoding'

import type { WalkLayer } from '@jbrowse/bandage-core/walkEncoding'
import type { LiftedWalk } from '@jbrowse/bandage-core/walkHighlight'

// The walks picked that a lifted walk draws: a thread's name is its first
// haplotype's, which need not be one of them
export const picksOf = (walk: Pick<LiftedWalk, 'name' | 'picked'>) =>
  walk.picked ?? [walk.name]

// Picked walks, each that states no colour given the colour core's default
// gives it at its haplotype's place among the picks. Core counts the walks a
// cut lifts, and a folded cut lifts each pick's pieces and threads, whose
// number changes with the zoom, so its count would recolour a haplotype as
// the view zooms. The pick's place does not change, and threadLayers gives
// every thread its first pick's stated colour.
// - Records of one haplotype (pathOrigin) share its place, as core lifts
//   them once.
// - Two or more haplotypes take the flat colour, with its family stated
//   beside it so what names the palette names the colour drawn. A pick alone
//   in a cut stays flat, rather than turning to a ramp as the others leave
//   the view.
// - One haplotype takes its family only, so core ramps it along its contig,
//   its pieces on that contig's one scale.
// - The reference keeps core's grey.
export function pickColors(
  layers: readonly WalkLayer[],
  isReference: (walk: string) => boolean,
): WalkLayer[] {
  const origins = [...new Set(layers.map(l => pathOrigin(l.walk).name))]
  const places = new Map(
    origins
      .filter(origin => !isReference(origin))
      .map((origin, at) => [origin, at]),
  )
  const together = origins.length > 1
  return layers.map(layer => {
    const at = places.get(pathOrigin(layer.walk).name)
    const { field, scheme, value } = layer.color ?? {}
    if (at === undefined || (field ?? scheme ?? value) !== undefined) {
      return layer
    }
    const encoding = resolveEncoding({ walk: layer.walk }, false, at, false)
    const [stop] = encodingStops(encoding)
    return {
      ...layer,
      color: {
        ...layer.color,
        scheme: encoding.scheme,
        ...(together && stop ? { value: abgrHex(stop.abgr) } : {}),
      },
    }
  })
}
