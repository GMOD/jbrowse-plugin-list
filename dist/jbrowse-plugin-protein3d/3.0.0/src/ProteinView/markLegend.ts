import { encodedColor } from './markEncoding'
import { DEFAULT_MARK_COLOR } from './residueMarks'

import type { ColorKeyEntry } from './components/ColorKey'
import type { ResidueMark } from './residueMarks'

function entryName(mark: ResidueMark) {
  const color = mark.encoding?.color
  return color && 'name' in color ? color.name : undefined
}

/**
 * One key entry for each distinct `name` among the marks' constant colors,
 * in the order the marks list them, with the color of the first mark that
 * has the name, as a scale's `names` name its colors. A mark colored by a
 * field has a key of its own, titled by its `legend`. The name is not
 * `encoding.color.legend.title`, which in the host heads a key section a
 * constant color does not draw.
 */
export function markLegend(marks: readonly ResidueMark[] | undefined) {
  const entries = new Map<string, ColorKeyEntry>()
  for (const mark of marks ?? []) {
    const name = entryName(mark)
    if (name !== undefined && !entries.has(name)) {
      entries.set(name, {
        label: name,
        color: encodedColor(mark.encoding, DEFAULT_MARK_COLOR),
      })
    }
  }
  return [...entries.values()]
}
