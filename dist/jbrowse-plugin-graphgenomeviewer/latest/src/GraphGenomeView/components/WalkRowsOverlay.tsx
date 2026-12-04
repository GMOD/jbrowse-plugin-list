import { useCallback, useMemo } from 'react'

import { barEnd, scaleBarTree } from '@jbrowse/bandage-core/layout/walkRowDraw'
import {
  paintWalkRowBlocks,
  paintWalkRowRibbons,
  walkRowBlocksTree,
  walkRowRibbonsTree,
  walkRowShapes,
} from '@jbrowse/bandage-core/layout/walkRowPaint'
import { computed, untracked } from 'mobx'
import { observer } from 'mobx-react'

import ElTree, { useSvgId } from './ElTree'
import {
  PaneOverlayCanvas,
  PaneSvgLayer,
  PaneTranslateGroup,
} from './PaneLayer'
import { dependOn } from '../pane/paneBase'
import { measureReadout } from '../readoutMeasure'
import {
  SECTION_HEADER_PX,
  walkRowTrees,
  walkRowTreesPanKey,
} from '../walkRowGroups'
import { paintWalkRowSpans, walkRowSpans } from '../walkRowSpans'

import type { GraphPaneModel } from '../model'
import type { El } from '@jbrowse/bandage-core/el'
import type { RowPitch } from '@jbrowse/bandage-core/layout/walkRowDraw'

// The walk-rows layout's bars: one per haplotype walk under the reference
// row, each on its own bp axis from the window's left edge. The runs paint as
// spans on a canvas, coloured by whether they are on the reference walk's
// path, and core's walkRowsTree draws the rest: unit separators, each row's
// genes from its own assembly's annotation, the allele a repeat genotype
// called and a readout. Under the
// reference-position ramp an aligned run takes the hue of the reference it is
// threaded through. In a tandem array that is the aligner's pick among
// near-identical copies, so the hue says which reference copy the graph used,
// not which one a copy resembles.
//
// The walk rows pair a repeat record's allele with each walk — see
// repeats/walkCalls.ts, which also holds the threshold a red readout is read
// off. Colouring each copy by its unit is jbrowse-plugin-tandem-repeat's.

// The spans are recut only when the rows, the zoom or the ramp change
const WalkRowSpansCanvas = observer(function WalkRowSpansCanvas({
  model,
}: {
  model: GraphPaneModel
}) {
  const spans = useMemo(
    () =>
      computed(() =>
        model.walkRowBars
          ? walkRowSpans(
              model.walkRowList,
              model.scaleX,
              model.referenceRampDomain,
            )
          : undefined,
      ),
    [model],
  )
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      const bars = model.walkRowBars
      const place = model.walkRowPlacement
      const pitch = model.walkRowPitch
      const painted = spans.get()
      if (!bars || !place || !pitch || !painted) {
        return
      }
      paintWalkRowSpans(ctx, painted, {
        ...model.screenTransform,
        width: model.drawingWidth,
        height: model.canvasHeight,
        rowPx: pitch.rowPx,
        barPx: pitch.barPx,
        origin: bars.origin,
        blocks: place.blocks(bars.rows.length + 1),
      })
    },
    [model, spans],
  )
  return (
    <PaneOverlayCanvas
      model={model}
      zIndex={3}
      testId="graph-walk-rows-spans"
      paint={paint}
    />
  )
})

// The ribbons between walk rows and the lettered blocks over their bars, as
// core shapes them at the pane's transform: ribbons from each stretch of a
// row to where the row below walks the same nodes, lavender where it walks
// them backwards, and blocks lettering copy A on two rows, and C where
// another row has A
function walkRowShapesOnPane(
  model: Pick<
    GraphPaneModel,
    | 'walkRowBars'
    | 'walkRowPlacement'
    | 'walkRowPitch'
    | 'walkRowRibbons'
    | 'sharedBlocks'
    | 'screenTransform'
    | 'fullSpec'
  >,
) {
  const bars = model.walkRowBars
  const place = model.walkRowPlacement
  const pitch = model.walkRowPitch
  const { scaleX, scaleY, translateX, translateY } = model.screenTransform
  return bars && place && pitch
    ? walkRowShapes(
        { links: model.walkRowRibbons, blocks: model.sharedBlocks },
        {
          x: offset => (bars.origin + offset) * scaleX + translateX,
          rowCentre: row => place.rowY(row) * scaleY + translateY,
          barPx: pitch.barPx,
        },
        model.fullSpec.rows,
      )
    : undefined
}

const WalkRowRibbonsCanvas = observer(function WalkRowRibbonsCanvas({
  model,
}: {
  model: GraphPaneModel
}) {
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      paintWalkRowRibbons(ctx, walkRowShapesOnPane(model)?.ribbons ?? [])
    },
    [model],
  )
  return (
    <PaneOverlayCanvas
      model={model}
      zIndex={2}
      testId="graph-walk-rows-ribbons"
      paint={paint}
    />
  )
})

const WalkRowBlocksCanvas = observer(function WalkRowBlocksCanvas({
  model,
}: {
  model: GraphPaneModel
}) {
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      paintWalkRowBlocks(ctx, walkRowShapesOnPane(model)?.blocks ?? [])
    },
    [model],
  )
  return (
    <PaneOverlayCanvas
      model={model}
      zIndex={3}
      testId="graph-walk-rows-blocks"
      paint={paint}
    />
  )
})

// Its own observer, so moving between rows redraws this rect and not every row
const HoveredWalkRow = observer(function HoveredWalkRow({
  model,
}: {
  model: GraphPaneModel
}) {
  const bars = model.walkRowBars
  const place = model.walkRowPlacement
  const pitch = model.walkRowPitch
  if (!bars || !place || !pitch || !model.hoveredWalkRowText) {
    return null
  }
  const rows = model.walkRowList
  const index = rows.findIndex(r => r.name === model.hoveredWalkRow)
  const row = rows[index]
  if (!row) {
    return null
  }
  const start = model.toScreen({ x: bars.origin, y: place.rowY(index) })
  return (
    <rect
      data-testid="graph-walk-row-hovered"
      x={start.x - 2}
      y={start.y - pitch.rowPx / 2 - 1}
      width={barEnd(row) * model.scaleX + 4}
      height={pitch.rowPx + 2}
      fill="none"
      stroke="#111"
      strokeWidth={1}
    />
  )
})

type WalkRowTreesSource = Pick<
  GraphPaneModel,
  | 'walkRowBars'
  | 'walkRowPlacement'
  | 'walkRowPitch'
  | 'walkRowGroups'
  | 'referenceRampDomain'
  | 'walkRowGenes'
  | 'scaleX'
  | 'scaleY'
  | 'translateX'
  | 'translateY'
  | 'drawingWidth'
  | 'canvasHeight'
  | 'rowVisitsNeeded'
>

// The rows' trees and the translate they were drawn at. A zoom redraws them,
// and a pan only when it culls another row or turns a readout round.
export function walkRowTreesOnPane(
  model: WalkRowTreesSource,
  idPrefix: string,
  vector: boolean,
) {
  const translate = () => ({
    translateX: model.translateX,
    translateY: model.translateY,
  })
  const frameAt = (
    pitch: RowPitch,
    at: { translateX: number; translateY: number },
  ) => ({
    scaleX: model.scaleX,
    scaleY: model.scaleY,
    translateX: at.translateX,
    translateY: at.translateY,
    width: model.drawingWidth,
    height: model.canvasHeight,
    ...pitch,
    bars: vector,
    measure: measureReadout,
  })
  const panKey = computed(() => {
    const bars = model.walkRowBars
    const place = model.walkRowPlacement
    const pitch = model.walkRowPitch
    return bars && place && pitch
      ? walkRowTreesPanKey(bars, place.rowY, frameAt(pitch, translate()), {
          comparing: model.rowVisitsNeeded,
        })
      : undefined
  })
  return computed(() => {
    const bars = model.walkRowBars
    const place = model.walkRowPlacement
    const pitch = model.walkRowPitch
    dependOn(panKey.get())
    const at = untracked(translate)
    return bars && place && pitch
      ? {
          at,
          trees: walkRowTrees(
            bars,
            model.walkRowGroups?.sections ?? [],
            place.rowY,
            frameAt(pitch, at),
            {
              ramp: model.referenceRampDomain,
              rowGenes: model.walkRowGenes,
              idPrefix,
              comparing: model.rowVisitsNeeded,
            },
          ),
        }
      : undefined
  })
}

const WalkSectionHeaders = observer(function WalkSectionHeaders({
  model,
}: {
  model: GraphPaneModel
}) {
  return model.walkRowPlacement?.headers.map(header => (
    <text
      key={header.key}
      x={10}
      y={model.toScreen({ x: 0, y: header.top }).y + SECTION_HEADER_PX - 4}
      fontFamily="sans-serif"
      fontSize={11}
      fontWeight="bold"
      fill="#333"
      data-testid="graph-walk-section"
    >
      {header.title}
    </text>
  ))
})

const SCALE_BAR_ROOM_PX = 14

// Under the last row, or at the pane's foot where the rows run past it, a
// scale bar of the rows' bp, which are not the ruler's
export const WalkRowsScaleBar = observer(function WalkRowsScaleBar({
  model,
}: {
  model: Pick<
    GraphPaneModel,
    'walkRowBars' | 'walkRowPlacement' | 'toScreen' | 'scaleX' | 'canvasHeight'
  >
}) {
  const bars = model.walkRowBars
  const place = model.walkRowPlacement
  const at =
    bars && place
      ? model.toScreen({ x: bars.origin, y: place.rowY(bars.rows.length + 1) })
      : undefined
  return at ? (
    <ElTree
      el={scaleBarTree(
        model.scaleX,
        Math.max(at.x, 0),
        Math.min(at.y + 4, model.canvasHeight - SCALE_BAR_ROOM_PX),
      )}
    />
  ) : null
})

// The rows' trees, their text set with no letter spacing of the page's, so a
// readout is drawn as wide as measureReadout found it
export const WalkRowTrees = observer(function WalkRowTrees({
  trees,
}: {
  trees: El[]
}) {
  return (
    <g letterSpacing={0}>
      {trees.map((tree, i) => (
        <ElTree key={i} el={tree} />
      ))}
    </g>
  )
})

// `vector` for an SVG export, which draws the bars as walkRowsTree's rects
const WalkRowsOverlay = observer(function WalkRowsOverlay({
  model,
  vector = false,
}: {
  model: GraphPaneModel
  vector?: boolean
}) {
  const idPrefix = useSvgId()
  const drawn = useMemo(
    () => walkRowTreesOnPane(model, idPrefix, vector),
    [model, idPrefix, vector],
  ).get()
  const shapes = vector ? walkRowShapesOnPane(model) : undefined
  return drawn ? (
    <>
      {vector || !model.walkRowRibbons ? null : (
        <WalkRowRibbonsCanvas model={model} />
      )}
      {vector ? null : <WalkRowSpansCanvas model={model} />}
      {vector || !model.sharedBlocks ? null : (
        <WalkRowBlocksCanvas model={model} />
      )}
      <PaneSvgLayer
        model={model}
        zIndex={3}
        overflow="visible"
        testId="graph-walk-rows"
      >
        {shapes ? <ElTree el={walkRowRibbonsTree(shapes.ribbons)} /> : null}
        <PaneTranslateGroup model={model} drawnAt={drawn.at}>
          <WalkRowTrees trees={drawn.trees} />
        </PaneTranslateGroup>
        {shapes ? <ElTree el={walkRowBlocksTree(shapes.blocks)} /> : null}
        <WalkSectionHeaders model={model} />
        <HoveredWalkRow model={model} />
        <WalkRowsScaleBar model={model} />
      </PaneSvgLayer>
    </>
  ) : null
})

export default WalkRowsOverlay
