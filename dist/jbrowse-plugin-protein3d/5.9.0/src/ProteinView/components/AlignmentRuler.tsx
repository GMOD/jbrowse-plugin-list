import React from 'react'

import { observer } from 'mobx-react'
import { alignmentCol } from 'p2s_mapper'

import { ROW_HEIGHT } from '../constants'

import type { JBrowsePluginProteinStructureModel } from '../model'
import type { CoordinateMapper } from 'p2s_mapper'

/** Which alignment columns get a tick, and which of those a label, in the
 * structure's author residue numbering (see residueNumber), so the ruler reads
 * like the paper and Mol*'s hover label. `residueNumber` gives undefined for a
 * residue that gets no tick, such as 100A beside 100. Pure so it can be tested
 * without the DOM. */
export function rulerTicks(
  alignmentToStructure: CoordinateMapper['alignmentToStructure'] | undefined,
  columns: number,
  residueNumber: (pos: number) => number | undefined,
  labelEvery = 10,
) {
  const ticks: { col: number; label?: string }[] = []
  if (!alignmentToStructure) {
    return ticks
  }
  for (let col = 0; col < columns; col++) {
    const pos = alignmentToStructure(alignmentCol(col))
    if (pos === undefined) {
      continue
    }
    const residue = residueNumber(pos)
    if (residue === undefined) {
      continue
    }
    if (residue % labelEvery === 0) {
      ticks.push({ col, label: `${residue}` })
    } else if (residue % (labelEvery / 2) === 0) {
      ticks.push({ col })
    }
  }
  return ticks
}

// a label is about four digits of 8 px type, so labels sit far enough apart
// that one never runs into the next however narrow a fitted column is
const LABEL_STEPS = [10, 50, 100, 500, 1000]
const LABEL_SPACING_PX = 40

/** The residue step between ruler labels at a column width */
export function labelStep(columnWidth: number) {
  return (
    LABEL_STEPS.find(step => step * columnWidth >= LABEL_SPACING_PX) ?? 5000
  )
}

const AlignmentRuler = observer(function AlignmentRuler({
  model,
  columns,
}: {
  model: JBrowsePluginProteinStructureModel
  columns: number
}) {
  const { columnWidth } = model
  const ticks = rulerTicks(
    model.panelMapper?.alignmentToStructure,
    columns,
    pos => (model.residueInserted(pos) ? undefined : model.residueNumber(pos)),
    labelStep(columnWidth),
  )
  return (
    <div
      style={{
        position: 'relative',
        height: '100%',
        color: '#888',
        fontSize: 8,
      }}
    >
      {ticks.map(({ col, label }) => (
        <span
          key={col}
          style={{
            position: 'absolute',
            left: col * columnWidth,
            top: 0,
            bottom: 0,
            borderLeft: '1px solid #aaa',
            paddingLeft: 2,
            lineHeight: `${ROW_HEIGHT}px`,
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </span>
      ))}
    </div>
  )
})

export default AlignmentRuler
