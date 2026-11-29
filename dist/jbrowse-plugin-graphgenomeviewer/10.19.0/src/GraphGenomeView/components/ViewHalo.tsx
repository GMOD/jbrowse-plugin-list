import { observer } from 'mobx-react'

import { useSvgId } from './ElTree'
import { PaneSvgLayer, PaneTransformGroup } from './PaneLayer'
import {
  VIEW_HALO_COLOR,
  VIEW_HALO_OPACITY,
  VIEW_HALO_STROKES,
} from '../viewHalo'

import type { GraphPaneModel } from '../model'

// A soft band behind the stretch of the drawn reference the linear view
// shows, under the canvas, so a pan that moves the view along a held drawing
// moves the band along it
const ViewHalo = observer(function ViewHalo({
  model,
}: {
  model: GraphPaneModel
}) {
  const id = `view-halo-${useSvgId()}`
  const pieces = model.viewHalo
  return pieces.length > 0 ? (
    <PaneSvgLayer model={model} zIndex={0} testId="graph-view-halo">
      <defs>
        <filter
          id={id}
          filterUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={model.paneWidth}
          height={model.canvasHeight}
        >
          <feGaussianBlur stdDeviation={model.contigThickness * 1.5} />
        </filter>
      </defs>
      <g filter={`url(#${id})`} opacity={VIEW_HALO_OPACITY}>
        <PaneTransformGroup model={model}>
          <path
            d={pieces.map(p => `M${p.x0} ${p.y0}L${p.x1} ${p.y1}`).join('')}
            fill="none"
            stroke={VIEW_HALO_COLOR}
            strokeWidth={model.contigThickness * VIEW_HALO_STROKES}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </PaneTransformGroup>
      </g>
    </PaneSvgLayer>
  ) : null
})

export default ViewHalo
