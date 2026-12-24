import React from 'react'

import { observer } from 'mobx-react'

import { cssPainterOf, ordinalPaint } from '../color/paint'
import { UNIPROT_FEATURE_COLOR } from '../uniprotFeatureTypes'
import { ENDPOINT_PAIR_TYPES } from '../uniprotFeatures'
import RangeBar, { rangeText } from './RangeBar'

import type { FeatureLayout } from '../hooks/useProteinFeatureTrackData'
import type { JBrowsePluginProteinStructureModel } from '../model'
import type { UniProtFeature } from '../uniprotFeatures'

const featureTypeColor = cssPainterOf(
  ordinalPaint([], UNIPROT_FEATURE_COLOR.scale),
)

// UniProt numbers a feature on the full-length protein. For a crystal fragment
// the ruler under the bar counts the authors' way, so name both when they
// differ rather than leave the reader to reconcile two numberings.
const FeatureTooltipContent = observer(function FeatureTooltipContent({
  feature,
  layout,
  model,
}: {
  feature: UniProtFeature
  layout: FeatureLayout
  model: JBrowsePluginProteinStructureModel
}) {
  const first = model.residueNumber(layout.structureStart)
  const last = model.residueNumber(layout.structureEnd - 1)
  const differs = first !== feature.start || last !== feature.end
  return (
    <div>
      <div>
        <strong>{feature.type}</strong>
      </div>
      <div>UniProt position: {rangeText(feature.start, feature.end)}</div>
      {differs ? (
        <div>
          Structure residue:{' '}
          {rangeText(
            model.residueLabel(layout.structureStart),
            model.residueLabel(layout.structureEnd - 1),
          )}
          {layout.clipped ? ' (the structure lacks the rest)' : ''}
        </div>
      ) : null}
      {feature.description ? <div>{feature.description}</div> : null}
    </div>
  )
})

// `selected` comes from the track rather than each bar reading the model's
// selection itself, so a click re-renders the two bars it changes instead of
// every bar of every track (p53 has 1,363 natural variants).
const FeatureBar = observer(function FeatureBar({
  layout,
  top,
  height,
  selected,
  tabStop,
  model,
}: {
  layout: FeatureLayout
  top: string
  height: string
  selected: boolean
  tabStop: boolean
  model: JBrowsePluginProteinStructureModel
}) {
  const { feature, structureStart: start, structureEnd: end } = layout
  const endsOnly = ENDPOINT_PAIR_TYPES.has(feature.type)
  return (
    <RangeBar
      alignmentStart={layout.alignmentStart}
      alignmentEnd={layout.alignmentEnd}
      top={top}
      height={height}
      color={featureTypeColor(feature.type)}
      selected={selected}
      tabStop={tabStop}
      endsOnly={endsOnly}
      tooltip={
        <FeatureTooltipContent
          feature={feature}
          layout={layout}
          model={model}
        />
      }
      ariaLabel={`${feature.type} ${rangeText(feature.start, feature.end)}`}
      dataAttributes={{
        'data-testid': `protein-feature-${feature.type}`,
        'data-feature-id': feature.uniqueId,
        'data-feature-start': feature.start,
        'data-feature-end': feature.end,
      }}
      onClick={() => {
        if (selected) {
          model.setSelectedFeatureId(undefined)
          model.setClickedStructureRanges([])
        } else {
          model.selectResidues(
            endsOnly && end - start > 1
              ? [
                  { start, end: start + 1 },
                  { start: end - 1, end },
                ]
              : [{ start, end }],
          )
          model.setSelectedFeatureId(feature.uniqueId)
        }
      }}
      model={model}
    />
  )
})

export default FeatureBar
