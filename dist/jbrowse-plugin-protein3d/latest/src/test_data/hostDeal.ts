import { categoricalColorScale } from '../vendor/jbrowse-color/categoricalScale'
import { groupKeyComparator } from '../vendor/jbrowse-color/groupKeys'

/**
 * The colors a host track's color channel paints `values` shown together,
 * dealt in its key order as `dealShownKeyColors` deals them.
 */
export function hostDeal(values: readonly string[]) {
  const scale = categoricalColorScale([], [], new Map())
  const batch = new Set(values)
  return new Map(
    [...batch]
      .sort(groupKeyComparator())
      .map(value => [value, scale.among(value, batch)]),
  )
}
