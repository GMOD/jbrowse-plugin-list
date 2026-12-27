import { FACET_GAP_PX, FACET_TITLE_PX } from '@jbrowse/bandage-core/facetGrid'
import { Canvas2DRenderer } from '@jbrowse/bandage-core/renderer/Canvas2DRenderer'
import { autorun, computed } from 'mobx'
import { observer } from 'mobx-react'
import { useEffect, useRef, useState } from 'react'

import { facetKeyRows, walkKeyRow } from '../legendSections'
import { FACET_KEY_ROW_PX } from '../pane/fitViews'
import { PAPER_CSS } from '../pane/paneBase'
import { picksOf } from '../pickColors'
import { hoverLayerStyle } from './HoverLayer'
import { LegendRowView } from './Legend'

import type { GraphPaneModel } from '../model'
import type { PaneHandlers } from './usePaneGestures'
import type { WalkLift } from '@jbrowse/bandage-core/walkHighlight'
import type { ReactNode } from 'react'

// The pane faceted by walk: the same layout drawn once per lifted walk, each
// panel with that walk alone shading along itself, so walks compare by where
// they go rather than by which lane is which colour. The panels share the
// pane's transform, so a pan, zoom or hover in one is in all of them.

const gridStyle = {
  position: 'absolute' as const,
  left: 0,
  top: 0,
  zIndex: 4,
  display: 'grid',
  gap: FACET_GAP_PX,
  lineHeight: 'normal',
}

const titleStyle = {
  height: FACET_TITLE_PX,
  maxWidth: '100%',
  padding: '2px 6px',
  boxSizing: 'border-box' as const,
  fontFamily: 'inherit',
  fontSize: 11,
  color: 'inherit',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  textAlign: 'left' as const,
  display: 'block',
}

const panelStyle = { position: 'relative' as const }

// The key line wraps to as many rows as its entries need and is measured for
// the pane's height, so no entry is ever squeezed or cut: each keeps its own
// width, up to the line's
const facetKeyStyle = {
  gridColumn: '1 / -1',
  minHeight: FACET_KEY_ROW_PX,
  padding: '2px 6px',
  boxSizing: 'border-box' as const,
  alignSelf: 'start',
  display: 'flex',
  flexWrap: 'wrap' as const,
  alignContent: 'flex-start',
  alignItems: 'center',
  columnGap: 14,
  rowGap: 2,
  fontSize: 11,
  lineHeight: '15px',
}

const facetKeyEntryStyle = {
  flexGrow: 0,
  flexShrink: 0,
  maxWidth: '100%',
}

const controlsStyle = { display: 'flex', gap: 14, marginLeft: 'auto' }

const FacetPanel = observer(function FacetPanel({
  model,
  lift,
  index,
  width,
  height,
  cell,
  handlers,
  canvasStyle,
}: {
  model: GraphPaneModel
  lift: WalkLift
  // its place among the model's facet drawings
  index: number
  width: number
  height: number
  cell: { gridRow: number; gridColumn: number }
  handlers: PaneHandlers
  canvasStyle: React.CSSProperties
}) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [hoverCanvas, setHoverCanvas] = useState<HTMLCanvasElement | null>(null)
  const walk = lift.walks[0]!
  useEffect(() => {
    if (!canvas || !hoverCanvas) {
      return undefined
    }
    const renderer = new Canvas2DRenderer(canvas)
    const hover = new Canvas2DRenderer(hoverCanvas)
    const drawing = computed(() => model.facetDrawings?.[index])
    let uploaded: ReturnType<typeof model.buildDrawing>
    const disposers = [
      autorun(() => {
        const grid = model.facetGrid
        if (grid) {
          renderer.resize(grid.width, grid.height)
        }
        const built = drawing.get()
        if (!built) {
          return
        }
        if (built !== uploaded) {
          renderer.uploadGeometry(built.batch)
          uploaded = built
        }
        model.applySelection(renderer)
        model.paint(renderer)
      }),
      autorun(() => {
        const grid = model.facetGrid
        if (grid) {
          hover.resize(grid.width, grid.height)
        }
        const built = drawing.get()
        if (built) {
          model.paintHover(hover, built.batch)
        }
      }),
    ]
    return () => {
      for (const dispose of disposers) {
        dispose()
      }
      renderer.dispose()
      hover.dispose()
    }
  }, [canvas, hoverCanvas, model, index])

  const picks = picksOf(walk)
  const label = picks.map(name => model.walkLabel(name)).join(', ')
  return (
    <div style={cell}>
      <button
        type="button"
        style={titleStyle}
        data-testid="graph-facet-title"
        onClick={() => {
          model.liftWalks([...picks])
          model.setFacet('')
        }}
      >
        <LegendRowView
          row={walkKeyRow(model, walk)}
          hint={`click to lift ${label} alone`}
          at={model.hoveredOn(walk)}
          oneLine
        />
      </button>
      <div style={panelStyle}>
        <canvas
          ref={setCanvas}
          data-testid="graph-facet-canvas"
          style={{ ...canvasStyle, width, height, display: 'block' }}
          {...handlers}
        />
        <canvas ref={setHoverCanvas} style={hoverLayerStyle} />
      </div>
    </div>
  )
})

const FacetPanels = observer(function FacetPanels({
  model,
  handlers,
  canvasStyle,
  controls,
}: {
  model: GraphPaneModel
  handlers: PaneHandlers
  canvasStyle: React.CSSProperties
  controls?: ReactNode
}) {
  const panels = model.facetPanels
  const grid = model.facetGrid
  const place = model.facetPlacement
  const keyRef = useRef<HTMLDivElement>(null)
  const faceted = !!panels && !!grid && !!place
  useEffect(() => {
    const el = keyRef.current
    if (!el) {
      return
    }
    const resizes = new ResizeObserver(() => {
      model.setFacetKeyHeight(el.offsetHeight)
    })
    resizes.observe(el)
    model.setFacetKeyHeight(el.offsetHeight)
    return () => {
      resizes.disconnect()
    }
  }, [model, faceted])
  if (!panels || !grid || !place) {
    return null
  }
  const { columns, width, height } = grid
  return (
    <div
      data-testid="graph-facet-panels"
      style={{
        ...gridStyle,
        width: model.paneWidth,
        minHeight: model.canvasHeight,
        gridTemplateColumns: `repeat(${columns}, ${width}px)`,
        background: PAPER_CSS,
      }}
    >
      {panels.map((lift, i) => (
        <FacetPanel
          key={`${i}:${lift.walks[0]!.name}`}
          model={model}
          lift={lift}
          index={i}
          width={width}
          height={height}
          cell={{
            gridRow: Math.floor(place.cells[i]! / columns) + 1,
            gridColumn: (place.cells[i]! % columns) + 1,
          }}
          handlers={handlers}
          canvasStyle={canvasStyle}
        />
      ))}
      <div
        ref={keyRef}
        style={{
          ...facetKeyStyle,
          gridRow:
            Math.floor(
              place.cells.reduce((a, b) => Math.max(a, b), -Infinity) / columns,
            ) + 2,
        }}
        data-testid="graph-facet-key"
      >
        {facetKeyRows(model).map(row => (
          <div key={row.key} style={facetKeyEntryStyle}>
            <LegendRowView row={row} />
          </div>
        ))}
        {controls ? <span style={controlsStyle}>{controls}</span> : null}
      </div>
    </div>
  )
})

export default FacetPanels
