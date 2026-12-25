import { LEGEND_INSET_PX } from '@jbrowse/bandage-core/labelLayout'
import { abgrToCssRgba } from '@jbrowse/bandage-core/renderer/colorBits'
import { ErrorBanner, LoadingOverlay } from '@jbrowse/core/ui'
import { isAlive } from '@jbrowse/mobx-state-tree'
import { useRenderingBackend } from '@jbrowse/render-core/useRenderingBackend'
import { observer } from 'mobx-react'
import { useEffect, useRef, useState } from 'react'

import { drawnLegendSections, legendSections } from '../legendSections'
import { PANE_RULE_CSS, PAPER_CSS } from '../pane/paneBase'
import { createGraphRenderer } from '../renderer/GraphRenderer'
import BubbleHalos from './BubbleHalos'
import BubbleLeader from './BubbleLeader'
import FacetPanels from './FacetPanels'
import GenePins from './GenePins'
import GraphToolbar from './GraphToolbar'
import HaplotypeSwitch from './HaplotypeSwitch'
import HighlightSpans from './HighlightSpans'
import HoverLayer from './HoverLayer'
import HoverTooltip from './HoverTooltip'
import { DIMMED_OPACITY } from './LabelChip'
import LabelLayer from './LabelLayer'
import LayoutSwitch from './LayoutSwitch'
import { LegendPanel } from './Legend'
import PaneContextMenu from './PaneContextMenu'
import PassBars from './PassBars'
import ReferenceStripOverlay from './ReferenceStripOverlay'
import TubeMapOverlay from './TubeMapOverlay'
import WalkRowsOverlay from './WalkRowsOverlay'
import WalkStrip from './WalkStrip'
import WalkStripLocator from './WalkStripLocator'
import { KeySwitch, useKeyControlStyles } from './keyControls'
import { KEY_MIN_WIDTH_PX } from './legendStyles'
import {
  usePaneGestures,
  usePointerInPane,
  useWheelZoom,
} from './usePaneGestures'

import type { GraphPaneModel } from '../model'
import type { CanvasHandle } from '@jbrowse/display-kit/DisplayChromeBase'
import type { CSSProperties, ReactNode, RefObject } from 'react'

const wrapperStyle = { position: 'relative' as const }

// The overlay origin has to be the canvas, not the wrapper: the wrapper also
// holds the toolbar, so anything positioned against it is offset by the
// toolbar's height, and a row label lands a whole row off the row it names.
const canvasAreaStyle = {
  position: 'relative' as const,
  lineHeight: 0,
  isolation: 'isolate' as const,
}

// Every row the key could show for the track's settings, laid out unseen and
// with no height, so the key's column is as wide as its widest and the
// drawing beside it holds still as rows come and go
const keySizerStyle: CSSProperties = {
  height: 0,
  overflow: 'hidden',
  visibility: 'hidden',
}

// The hairline between a drawing cut at the key's column and the key, over
// the drawing and under the strip and the key
const keyRuleStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  width: 1,
  background: PANE_RULE_CSS,
  pointerEvents: 'none',
  zIndex: 2,
}

// Under a transparent canvas, from below the reference strip down, so the
// linear view's gridlines show only behind the strip
const paperStyle = {
  position: 'absolute' as const,
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 0,
}

// Above the labels, pins and legends drawn over the canvas, and with the line
// height the canvas area zeroes, which would collapse the overlay's label
const loadingLayerStyle = {
  position: 'absolute' as const,
  inset: 0,
  zIndex: 10,
  lineHeight: 'normal',
  pointerEvents: 'none' as const,
}

const rowLabelStyle = {
  position: 'absolute' as const,
  left: 6,
  transform: 'translateY(-50%)',
  background: 'rgba(255,255,255,0.82)',
  padding: '0 4px',
  borderRadius: 3,
  fontSize: 11,
  // explicit, because the canvas container zeroes line-height to kill the
  // inline-block gap under the canvas. Inherited, that collapses the label to a
  // zero-height box: it still paints, but it has no layout, so anything asking
  // whether it is visible (a screenshot spec's waitForVisible, a11y tooling)
  // is told no.
  lineHeight: '16px',
  whiteSpace: 'nowrap' as const,
  pointerEvents: 'none' as const,
  zIndex: 4,
}

// Names the rows of a row-structured layout (anchored, sample rows). Without
// them the layout draws real structure that cannot be read: a stack of bars
// where every row means something and nothing says what.
//
// Positioned from the layout's own `rowLabels` through the same transform the
// canvas draws with, so a label tracks its row across pan and zoom instead of
// sitting at a measured pixel. It therefore has to be mounted in the canvas's
// own positioning context (canvasAreaStyle) — against the wrapper it picks up
// the toolbar's height and names the wrong row. Pinned to the left edge rather
// than to the row's own x, because a row's leftmost node is wherever its first
// allele happens to branch.
//
// Keyed on the row, not on the label: two rows can have the same words. The
// sample-row layout names row 0 for the assembly the backbone comes from and
// the rows below it for the samples contributing alleles, and a diploid
// reference is in both lists — one haplotype is the reference path, the other
// walks alleles of its own, and `parsePanSN` reduces both to one sample name.
const RowLabels = observer(function RowLabels({
  model,
}: {
  model: GraphPaneModel
}) {
  return (
    <>
      {model.visibleRowLabels.map(({ label, y, top }) => (
        <div
          key={y}
          data-testid="graph-row-label"
          style={{ ...rowLabelStyle, top }}
        >
          {label}
        </div>
      ))}
    </>
  )
})

// Top right, in the column the fit leaves it (keyColumnPx), or over the
// drawing where the key takes no column. Every key stretches to the widest,
// so together they read as one panel. It takes the pointer, for its rows'
// titles and its close button.
const legendStackStyle = {
  position: 'absolute' as const,
  display: 'flex',
  flexDirection: 'column' as const,
  borderRadius: 3,
  overflowX: 'hidden' as const,
  overflowY: 'auto' as const,
  // over the bubble leaders (6), whose lines run up to the strip past it
  zIndex: 7,
}

// A line that runs on behind the key ends at an edge a reader sees. Outside
// the height the key is measured at
const keyFrameStyle = {
  boxSizing: 'content-box' as const,
  border: `1px solid ${PANE_RULE_CSS}`,
}

// The key of the whole drawing, in view or not, laid out unseen for its height: the
// band a drawing leaves its key is that, so a row that comes and goes as the
// view pans moves nothing
const bandSizerStyle = {
  position: 'absolute' as const,
  right: LEGEND_INSET_PX,
  bottom: 0,
  visibility: 'hidden' as const,
  pointerEvents: 'none' as const,
}
// the layout switch's room in it
const bandSwitchStyle = { width: 160, height: 44 }

const nodeLabelStyle = {
  position: 'absolute' as const,
  transform: 'translate(-50%, -50%)',
  background: 'rgba(255,255,255,0.78)',
  padding: '0 3px',
  borderRadius: 3,
  fontSize: 10,
  lineHeight: '13px',
  whiteSpace: 'nowrap' as const,
  pointerEvents: 'none' as const,
  zIndex: 3,
}

// The row over the key: the track's haplotype switch, where it has one, and
// the switch that draws the key or takes it away
const KeyControls = observer(function KeyControls({
  model,
  haplotypes,
}: {
  model: GraphPaneModel
  haplotypes: boolean
}) {
  const { classes } = useKeyControlStyles()
  return (
    <div className={classes.row}>
      {haplotypes ? <HaplotypeSwitch model={model} inline /> : null}
      <KeySwitch model={model} />
    </div>
  )
})

// Measures a box of the legends for the model, at rest only, and again on
// returning to rest: a hover's walk keys would otherwise refit the view, and
// the refit clears the hover that grew them. The stack at the top right is
// the key under it, or under legend.placement 'corner' the controls alone,
// the key being the corner's box.
//
// The last callback can land after the track is closed. scrollHeight is the
// whole box, even where the pane caps it to scroll, so the pane still grows
// to show it all when it can. The key mounts once it has sections, which can
// be after this, so each measure observes what the box holds.
function useMeasured(
  ref: RefObject<HTMLDivElement | null>,
  model: GraphPaneModel,
  shape: string | undefined,
  part: 'key' | 'controls' | 'band' | undefined,
) {
  const atRest = model.legendAtRest
  useEffect(() => {
    const el = ref.current
    if (!el || !atRest || !part) {
      return
    }
    const resizes = new ResizeObserver(() => {
      measure()
    })
    const measure = () => {
      for (const child of el.children) {
        resizes.observe(child)
      }
      if (isAlive(model) && model.legendAtRest) {
        const size = { width: el.offsetWidth, height: el.scrollHeight }
        if (part === 'controls') {
          model.setKeyControlsSize(size)
        } else if (part === 'band') {
          model.setFullKeyHeight(size.height)
        } else {
          model.setLegendSize(size, shape)
        }
      }
    }
    resizes.observe(el)
    measure()
    return () => {
      resizes.disconnect()
    }
  }, [ref, model, atRest, shape, part])
}

// Measures itself for the model, so no label is placed under a legend and
// none gives way to one that is not drawn.
//
// `children`, the controls, stand at the top right whether the key is drawn
// or not; `heading`, the layout switch, is part of the key and goes with it: a
// column's first row, or the end of a strip. Under legend.placement 'corner'
// the key lies at a track's bottom right, or in the corner of a view of its own
// that the model finds clear, measured apart from the controls, which keep the
// top right alone
export const Legends = observer(function Legends({
  model,
  heading,
  children,
}: {
  model: GraphPaneModel
  heading?: ReactNode
  children?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const cornerRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLDivElement>(null)
  // what the key draws, which the model derives as the drawing changes, so
  // the labels wait for its measure; the panel draws in the same render, so
  // the measure after it is of that key
  const shape = model.keyShape
  const corner = model.keyInCorner
  // whether the key is drawn is part of its shape, so a key hidden or brought
  // back is measured again and the frame a pan held lets go
  useEffect(() => {
    model.setKeyShapeOf(() =>
      JSON.stringify([model.legendShown, legendSections(model)]),
    )
  }, [model])
  useMeasured(ref, model, shape, corner ? 'controls' : 'key')
  useMeasured(cornerRef, model, shape, corner ? 'key' : undefined)
  useMeasured(bandRef, model, shape, corner ? 'band' : undefined)
  const top = LEGEND_INSET_PX + model.referenceStripZonePx
  const key = model.legendShown ? (
    <>
      {corner ? null : heading}
      <LegendPanel
        model={model}
        sections={drawnLegendSections(model)}
        columns={corner}
        controls={corner ? heading : undefined}
      />
    </>
  ) : null
  const box = corner ? (model.keyCorner ?? model.keyUnderControls) : undefined
  return (
    <>
      <div
        ref={ref}
        data-testid="graph-legend-stack"
        style={{
          ...legendStackStyle,
          top,
          ...(model.showsKeyRule
            ? { left: model.drawingWidth + LEGEND_INSET_PX }
            : { right: LEGEND_INSET_PX }),
          minWidth:
            model.legendShown && model.legendPlacement === 'column'
              ? KEY_MIN_WIDTH_PX
              : undefined,
          maxHeight: model.canvasHeight - LEGEND_INSET_PX - top,
        }}
      >
        {children}
        {box ? null : key}
        {model.legendShown && model.legendPlacement === 'column' ? (
          <div
            aria-hidden
            data-testid="graph-key-column-sizer"
            style={keySizerStyle}
          >
            <LegendPanel
              model={model}
              sections={legendSections(model, model.possibleGraphKey)}
              bare
            />
          </div>
        ) : null}
      </div>
      {box ? (
        <div
          ref={cornerRef}
          data-testid="graph-key-corner"
          data-corner={model.keyCorner?.corner}
          style={{
            ...legendStackStyle,
            // From the edge its corner names: placed by a left edge that the
            // last measure set, a key once narrow had no room to be measured
            // any wider, and wrapped its rows beside blank paper
            ...(model.keyCorner?.corner.endsWith('left')
              ? { left: box.x0 }
              : { right: LEGEND_INSET_PX }),
            ...(model.keyHoldsFoot ? keyFrameStyle : {}),
            top: box.y0,
            maxHeight: model.canvasHeight - LEGEND_INSET_PX - box.y0,
          }}
        >
          {key}
        </div>
      ) : null}
      {corner && model.keyHoldsFoot ? (
        <div
          ref={bandRef}
          aria-hidden
          data-testid="graph-key-band-sizer"
          style={bandSizerStyle}
        >
          <LegendPanel
            model={model}
            sections={legendSections(model, model.wholeGraphKey)}
            columns
            controls={heading ? <div style={bandSwitchStyle} /> : undefined}
            bare
          />
        </div>
      ) : null}
    </>
  )
})

// Writes each node's length onto it, which is what Bandage's Length label does.
// graphLabels applies the same transform the canvas draws with, so a label
// tracks its node across pan and zoom, and decides which labels fit; this only
// paints them, mounted in the canvas's own positioning context for the reason
// RowLabels is.
export const GraphSizeLabels = observer(function GraphSizeLabels({
  model,
}: {
  model: GraphPaneModel
}) {
  return (
    <>
      {model.overlayLabels.sizes.map(({ key, node, text, x, y, color }) => (
        <div
          key={key}
          data-testid="graph-size-label"
          style={{
            ...nodeLabelStyle,
            ...(color === undefined ? {} : { color: abgrToCssRgba(color) }),
            left: x,
            top: y,
            opacity: model.nodeFaded(node) ? DIMMED_OPACITY : undefined,
          }}
        >
          {text}
        </div>
      ))}
    </>
  )
})

type PaneCanvas = Pick<CanvasHandle, 'canvasRef' | 'canvas'>

interface OwnChrome {
  renderError: unknown
  retryRender: () => void
}

// `ownChrome` absent for a pane inside a track, whose controls, loading
// state and errors are the track's `DisplayChrome`. A hosted pane whose x the
// host places takes no pan or wheel of its own: those are the linear view's,
// as on any other track. One drawing its own coordinates inside a track keeps
// them, and keeps them from the view.
const GraphCanvasBody = observer(function GraphCanvasBody({
  model,
  handle: { canvasRef, canvas },
  ownChrome,
}: {
  model: GraphPaneModel
  handle: PaneCanvas
  ownChrome?: OwnChrome
}) {
  const {
    handlers,
    canvasStyle,
    surfaceProps,
    labelHandlers,
    contextMenu,
    closeContextMenu,
  } = usePaneGestures(model)
  const [area, setArea] = useState<HTMLDivElement | null>(null)
  useWheelZoom(area, canvas, model)
  const faceted = model.facetPanels !== undefined
  usePointerInPane(model)

  return (
    <div style={wrapperStyle} {...surfaceProps}>
      {ownChrome ? <GraphToolbar model={model} /> : null}

      <div
        ref={setArea}
        style={canvasAreaStyle}
        {...labelHandlers}
        onMouseEnter={() => {
          model.setPointerInPane(true)
        }}
        onMouseLeave={() => {
          if (isAlive(model)) {
            model.setPointerInPane(false)
          }
        }}
      >
        {model.referenceStripShown ? (
          <div
            style={{
              ...paperStyle,
              top: model.referenceStripZonePx,
              background: PAPER_CSS,
            }}
          />
        ) : null}
        {model.showsKeyRule ? (
          <div
            data-testid="graph-key-rule"
            style={{
              ...keyRuleStyle,
              left: model.drawingWidth,
              height: model.canvasHeight,
            }}
          />
        ) : null}
        <canvas
          ref={canvasRef}
          data-testid="graph-genome-canvas"
          style={{
            ...canvasStyle,
            width: model.paneWidth,
            height: model.canvasHeight,
            clipPath: model.drawingClip,
            maskImage: model.drawingMask,
            display: 'block',
            position: 'relative',
            zIndex: 1,
          }}
          {...handlers}
        />

        {faceted ? (
          <FacetPanels
            model={model}
            handlers={handlers}
            canvasStyle={canvasStyle}
            controls={
              ownChrome ? null : (
                <>
                  <LayoutSwitch model={model} inline />
                  <HaplotypeSwitch model={model} inline />
                </>
              )
            }
          />
        ) : (
          <>
            <TubeMapOverlay model={model} />
            <HoverLayer model={model} />
            <ReferenceStripOverlay model={model} />
            <RowLabels model={model} />
            <GraphSizeLabels model={model} />
            <HighlightSpans model={model} />
            <BubbleHalos model={model} />
            <BubbleLeader model={model} />
            <GenePins model={model} />
            <LabelLayer model={model} />
            <WalkRowsOverlay model={model} />
            <WalkStripLocator model={model} />
            <Legends
              model={model}
              heading={
                ownChrome ? null : (
                  <LayoutSwitch
                    model={model}
                    named={model.keyInCorner && model.keyHoldsFoot}
                  />
                )
              }
            >
              <KeyControls model={model} haplotypes={!ownChrome} />
            </Legends>
          </>
        )}

        {ownChrome ? (
          <div style={loadingLayerStyle}>
            <LoadingOverlay
              isVisible={model.isLoading}
              immediate={!model.layoutResult}
              statusMessage={model.statusMessage}
              onCancel={
                model.canCancelLoad
                  ? () => {
                      model.cancelLoad()
                    }
                  : undefined
              }
            />
          </div>
        ) : null}

        <HoverTooltip model={model} chip={model.hoveredChip} />
      </div>

      <PassBars model={model} />

      {model.walkStripShown ? <WalkStrip model={model} /> : null}

      <PaneContextMenu
        model={model}
        at={contextMenu}
        onClose={closeContextMenu}
      />

      {ownChrome?.renderError ? (
        <ErrorBanner
          error={ownChrome.renderError}
          onReset={ownChrome.retryRender}
        />
      ) : null}

      {ownChrome && model.error ? (
        <ErrorBanner
          error={model.error}
          onReset={
            model.canRetryLoad
              ? () => {
                  model.retryLoad()
                }
              : undefined
          }
        />
      ) : null}
    </div>
  )
})

const StandaloneGraphCanvas = observer(function StandaloneGraphCanvas({
  model,
}: {
  model: GraphPaneModel
}) {
  const { canvasRef, canvas, error, retry } = useRenderingBackend(
    createGraphRenderer,
    model,
  )
  return (
    <GraphCanvasBody
      model={model}
      handle={{ canvasRef, canvas }}
      ownChrome={{ renderError: error, retryRender: retry }}
    />
  )
})

const GraphCanvas = observer(function GraphCanvas({
  model,
  handle,
}: {
  model: GraphPaneModel
  handle?: PaneCanvas
}) {
  return handle ? (
    <GraphCanvasBody model={model} handle={handle} />
  ) : (
    <StandaloneGraphCanvas model={model} />
  )
})

export default GraphCanvas
