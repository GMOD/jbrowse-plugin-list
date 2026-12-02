import { encodedColor } from './markEncoding'
import { DEFAULT_MARK_COLOR } from './residueMarks'

import type { ColorKeyEntry } from './components/ColorKey'
import type { ResidueMark } from './residueMarks'

/**
 * One key entry for each distinct `legend` text among the marks, in the order
 * the marks list them, with the color of the first mark that has the text.
 */
export function markLegend(marks: readonly ResidueMark[] | undefined) {
  const entries = new Map<string, ColorKeyEntry>()
  for (const mark of marks ?? []) {
    if (mark.legend !== undefined && !entries.has(mark.legend)) {
      entries.set(mark.legend, {
        label: mark.legend,
        color: encodedColor(mark.encoding, DEFAULT_MARK_COLOR),
      })
    }
  }
  return [...entries.values()]
}
