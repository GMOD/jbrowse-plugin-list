import { drawReferenceStrip } from '@jbrowse/bandage-core/referenceStrip'
import { observer } from 'mobx-react'
import { useCallback } from 'react'

import { PaneOverlayCanvas } from './PaneLayer'

import type { GraphPaneModel } from '../model'

// Each reference segment at its bp in the linear view, onto the pane's
// canvas or the linear view's SVG export, inside the region it is drawn for
// where the view shows several
export function paintReferenceStrip(
  ctx: CanvasRenderingContext2D,
  model: GraphPaneModel,
  {
    lit,
    dpr,
  }: { lit: GraphPaneModel['referenceStripLit'] | undefined; dpr: number },
) {
  const frame = model.hostBpFrame
  const region = model.hostRegion
  if (frame) {
    if (region) {
      ctx.clearRect(0, 0, model.paneWidth, model.referenceStripZonePx)
      ctx.save()
      ctx.beginPath()
      ctx.rect(region.x0, 0, region.x1 - region.x0, model.canvasHeight)
      ctx.clip()
    }
    drawReferenceStrip(ctx, model.referenceStripBlocks, frame, {
      width: model.paneWidth,
      lit,
      dpr,
      labels: model.referenceStripLabels,
      referenceLabel: model.referenceStripReferenceLabel,
      collapsed: model.referenceStripCollapsed,
    })
    if (region) {
      ctx.restore()
    }
  }
}

// Each reference segment at its bp in the linear view, over a drawing that
// has no bp axis of its own. Repainted by an autorun, so a pan in the linear
// view moves the strip in the same frame as its other tracks.
const ReferenceStripOverlay = observer(function ReferenceStripOverlay({
  model,
}: {
  model: GraphPaneModel
}) {
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, dpr: number) => {
      paintReferenceStrip(ctx, model, { lit: model.referenceStripLit, dpr })
    },
    [model],
  )
  return (
    <PaneOverlayCanvas
      model={model}
      zIndex={5}
      shown={model.referenceStripShown}
      testId="graph-reference-strip"
      paint={paint}
    />
  )
})

export default ReferenceStripOverlay
