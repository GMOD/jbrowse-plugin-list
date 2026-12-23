import { exonOutlineTree } from '@jbrowse/bandage-core/genes/exonOutline'
import { observer } from 'mobx-react'

import ElTree, { PANE_TRANSFORM, useSvgId } from './ElTree'
import { PaneSvgLayer, PaneTransformGroup } from './PaneLayer'

import type { GraphPaneModel } from '../model'

const LitGenes = observer(function LitGenes({
  model,
}: {
  model: GraphPaneModel
}) {
  return model.litGenes.length > 0 ? (
    <PaneSvgLayer model={model} zIndex={2} testId="graph-lit-genes">
      <PaneTransformGroup model={model}>
        {model.litGenes.map(({ id, d, width, opacity }) => (
          <path
            key={id}
            d={d}
            fill="none"
            stroke="#fff"
            strokeOpacity={opacity}
            strokeWidth={width}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </PaneTransformGroup>
    </PaneSvgLayer>
  ) : null
})

const GenePins = observer(function GenePins({
  model,
}: {
  model: GraphPaneModel
}) {
  const id = `exon-outline-${useSvgId()}`
  const tree = exonOutlineTree(model.exonOutlines, {
    id,
    width: model.paneWidth,
    height: model.canvasHeight,
    transform: PANE_TRANSFORM,
    ...model.exonOutlineStyle,
    colors: model.geneColors,
    cuts: model.exonCuts,
  })
  return tree ? (
    <>
      <PaneSvgLayer model={model} zIndex={2} testId="graph-gene-pins">
        <ElTree el={tree} pane={model} />
      </PaneSvgLayer>
      <LitGenes model={model} />
    </>
  ) : null
})

export default GenePins
