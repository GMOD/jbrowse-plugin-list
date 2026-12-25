import { FACET_GAP_PX, FACET_TITLE_PX } from '@jbrowse/bandage-core/facetGrid'
import { LEGEND_INSET_PX } from '@jbrowse/bandage-core/labelLayout'
import { LABEL_CHAR_PX } from '@jbrowse/bandage-core/overlayLabels'
import { Canvas2DRenderer } from '@jbrowse/bandage-core/renderer/Canvas2DRenderer'
import { abgrToCssRgba } from '@jbrowse/bandage-core/renderer/colorBits'
import { svgCanvas } from '@jbrowse/bandage-core/renderer/svgCanvas'
import { PaintLayer } from '@jbrowse/core/util/paintLayer'

import {
  countWords,
  drawnLegendSections,
  facetKeyRows,
  rowPitch,
  swatchColumn,
  swatchWidth,
  walkKeyRow,
} from '../legendSections'
import { PANE_RULE_CSS } from '../pane/paneBase'
import BubbleHalos from './BubbleHalos'
import BubbleLeader from './BubbleLeader'
import GenePins from './GenePins'
import HighlightSpans from './HighlightSpans'
import { DIMMED_OPACITY } from './LabelChip'
import LabelLayer from './LabelLayer'
import { keyRuns } from './Legend'
import { SvgSwatch } from './LegendSwatch'
import { paintReferenceStrip } from './ReferenceStripOverlay'
import { paintTubeMap } from './TubeMapOverlay'
import WalkRowsOverlay from './WalkRowsOverlay'
import { canvasCtx } from './alphaCtx'
import { HEADING_GAP_PX, HEADING_INK, KEY_MIN_WIDTH_PX } from './legendStyles'

import type { LegendRow } from '../legendSections'
import type { GraphPaneModel } from '../model'
import type { WalkLift } from '@jbrowse/bandage-core/walkHighlight'

const FONT = { fontFamily: 'sans-serif', fontSize: 11 }
const ROW_PX = 16
const RASTER_SCALE = 2

// The drawing's nodes and edges through the pane's own transform, so the
// export lines up with the linear view's ruler wherever the screen does
// eslint-disable-next-line local/no-restricted-syntax -- drawn inside a frozen SVG figure
function Body({
  model,
  lift,
  drawPaths,
  width,
  height,
  rasterize,
}: {
  model: GraphPaneModel
  lift: WalkLift | undefined
  drawPaths: boolean
  width: number
  height: number
  rasterize: boolean
}) {
  // the view as it is, though a gesture's window may not have settled yet
  const built = model.buildDrawing(lift, drawPaths, model.liveBuildView)
  if (!built) {
    return null
  }
  const k = rasterize ? RASTER_SCALE : 1
  const vector = rasterize ? undefined : svgCanvas(width, height)
  const canvas = vector?.canvas ?? document.createElement('canvas')
  if (!vector) {
    canvas.width = Math.round(width * k)
    canvas.height = Math.round(height * k)
  }
  const { scaleX, scaleY, translateX, translateY } = model.screenTransform
  const renderer = new Canvas2DRenderer(canvas)
  renderer.uploadGeometry(built.batch)
  renderer.updateTransform({
    scaleX: scaleX * k,
    scaleY: scaleY * k,
    translateX: translateX * k,
    translateY: translateY * k,
    dpr: k,
  })
  renderer.render([0, 0, 0, 0])
  return vector ? (
    <svg width={width} height={height} overflow="hidden">
      <g dangerouslySetInnerHTML={{ __html: vector.markup() }} />
    </svg>
  ) : (
    <image width={width} height={height} href={canvas.toDataURL('image/png')} />
  )
}

interface KeyRow {
  key: string
  width: number
  height: number
  draw: (left: number) => React.ReactNode
}

// A group's name in small capitals, a gap below the rows before it
function svgHeading(
  heading: string,
  key: string,
  pitch: number,
  first: boolean,
): KeyRow {
  const gap = first ? 0 : HEADING_GAP_PX
  const text = heading.toUpperCase()
  return {
    key,
    width: text.length * LABEL_CHAR_PX,
    height: pitch + gap,
    draw: left => (
      <text
        key={key}
        fontFamily="sans-serif"
        fontSize={9.5}
        fontWeight={600}
        letterSpacing="0.06em"
        x={left}
        y={gap}
        fill={HEADING_INK}
      >
        {text}
      </text>
    ),
  }
}

// A legend row as the screen lays it out: its swatch, then its words, the
// line under it if any; a note is grey words alone. A `column` is the slot
// every swatch of the key is centred in.
function svgRow(
  row: LegendRow,
  id: string,
  pitch = ROW_PX,
  column?: number,
): KeyRow {
  if (!row.swatch) {
    return {
      key: row.key,
      width: row.label.length * LABEL_CHAR_PX,
      height: pitch,
      draw: left => (
        <text key={row.key} {...FONT} x={left} y={0} fill="#666">
          {row.label}
        </text>
      ),
    }
  }
  const swatch = row.swatch
  const sw = column ?? swatchWidth(swatch)
  const indent = column === undefined ? 0 : column + 5
  const words = (row.strong ?? '') + row.label
  const reserved = row.sizer === undefined ? '' : ` ${countWords(row.sizer)}`
  return {
    key: row.key,
    width: Math.max(
      sw + 5 + (words.length + reserved.length) * LABEL_CHAR_PX,
      indent + (row.under?.length ?? 0) * LABEL_CHAR_PX,
    ),
    height: row.under === undefined ? pitch : pitch * 2,
    draw: left => (
      <g key={row.key} {...FONT}>
        {row.count && row.title ? <title>{row.title}</title> : null}
        <SvgSwatch
          swatch={swatch}
          x={left + (sw - swatchWidth(swatch)) / 2}
          id={id}
        />
        <text x={left + sw + 5} y={0}>
          {row.strong ? <tspan fontWeight="bold">{row.strong}</tspan> : null}
          {row.label}
          {row.count ? <tspan>{` ${countWords(row.count)}`}</tspan> : null}
        </text>
        {row.under ? (
          <text x={left + indent} y={pitch}>
            {row.under}
          </text>
        ) : null}
      </g>
    ),
  }
}

const KEY_RUN_GAP_PX = 14

// Rows in order in this many columns, the tallest as short as it can be
function rowColumns(rows: readonly KeyRow[], columns: number) {
  const within = (room: number) => {
    const out: KeyRow[][] = [[]]
    let held = 0
    for (const row of rows) {
      if (held > 0 && held + row.height > room) {
        out.push([])
        held = 0
      }
      out.at(-1)!.push(row)
      held += row.height
    }
    return out
  }
  let room = rows.reduce((sum, row) => sum + row.height, 0) / columns
  while (within(room).length > columns) {
    room++
  }
  return within(room)
}

// The screen's legend panel, section by section, in columns side by side
// where the screen lays it so, in a corner
// eslint-disable-next-line local/no-restricted-syntax -- drawn inside a frozen SVG figure
function Keys({
  model,
  idPrefix,
}: {
  model: GraphPaneModel
  idPrefix: string
}) {
  const sections = drawnLegendSections(model)
  if (sections.length === 0) {
    return null
  }
  const all = sections.flatMap(section => section.rows)
  const pitch = rowPitch(all)
  const column = swatchColumn(all)
  const rowsOf = ({ testid, rows, spaced }: (typeof sections)[number]) => [
    ...(spaced
      ? [
          {
            key: `${testid}-gap`,
            width: 0,
            height: HEADING_GAP_PX,
            draw: () => null,
          },
        ]
      : []),
    ...rows.map((row, i) =>
      svgRow(row, `${idPrefix}-${testid}-${i}`, pitch, column),
    ),
  ]
  // each row's place from the key's top left corner, in a key `px` wide
  const layIn = (px: number) => {
    const groups = model.keyInCorner
      ? keyRuns(sections, { ...model.keySpace, px })
      : [sections.map(section => ({ sections: [section], columns: 1 }))]
    const placed: { row: KeyRow; x: number; y: number }[] = []
    let across = 0
    let down = 0
    for (const run of groups) {
      let y = 0
      let width = 0
      for (const { sections: held, columns } of run) {
        const [first] = held
        if (first?.heading) {
          const row = svgHeading(
            first.heading,
            `${first.testid}-heading`,
            pitch,
            y === 0,
          )
          placed.push({ row, x: across, y })
          y += row.height
          width = Math.max(width, row.width)
        }
        let x = 0
        let foot = y
        for (const rows of rowColumns(held.flatMap(rowsOf), columns)) {
          let at = y
          for (const row of rows) {
            placed.push({ row, x: across + x, y: at })
            at += row.height
          }
          foot = Math.max(foot, at)
          x += rows.reduce((w, r) => Math.max(w, r.width), 0) + KEY_RUN_GAP_PX
        }
        width = Math.max(width, x - KEY_RUN_GAP_PX)
        y = foot
      }
      across += width + KEY_RUN_GAP_PX
      down = Math.max(down, y)
    }
    return { placed, width: across - KEY_RUN_GAP_PX, height: down }
  }
  const pad = 6
  // a figure's rows do not wrap, so the screen's columns can run past the
  // pane's edge: it takes fewer until they do not
  const room = model.paneWidth - 2 * LEGEND_INSET_PX - 2 * pad
  let asked = Math.min(model.keySpace.px, room)
  let laid = layIn(asked)
  while (model.keyInCorner && laid.width > room && asked > KEY_MIN_WIDTH_PX) {
    asked -= KEY_MIN_WIDTH_PX / 4
    laid = layIn(asked)
  }
  const { placed } = laid
  const boxWidth = laid.width + pad * 2
  const boxHeight = laid.height + pad
  // under legend.placement 'corner', in the screen's corner, against its
  // edges there
  const corner = model.keyInCorner ? model.keyCorner : undefined
  const left =
    (model.showsKeyRule
      ? model.drawingWidth + LEGEND_INSET_PX
      : corner?.corner.endsWith('left')
        ? LEGEND_INSET_PX
        : model.paneWidth - LEGEND_INSET_PX - boxWidth) + pad
  const top = corner?.corner.startsWith('bottom')
    ? model.canvasHeight - LEGEND_INSET_PX - boxHeight
    : (corner?.y0 ?? LEGEND_INSET_PX + model.referenceStripZonePx)
  const baseline = top + pad / 2 + pitch / 2 + 4
  return (
    <g data-testid="graph-svg-keys">
      <rect
        x={left - pad}
        y={top}
        width={boxWidth}
        height={boxHeight}
        rx={3}
        fill="#fff"
        stroke={model.keyHoldsFoot && corner ? PANE_RULE_CSS : undefined}
      />
      {placed.map(({ row, x, y }) => (
        <g key={row.key} transform={`translate(0 ${baseline + y})`}>
          {row.draw(left + x)}
        </g>
      ))}
    </g>
  )
}

// Words on a pale rounded backing, as the screen's labels sit
// eslint-disable-next-line local/no-restricted-syntax -- drawn inside a frozen SVG figure
function Chip({
  x,
  y,
  text,
  fontSize,
  anchor,
  ink = '#18181c',
}: {
  x: number
  y: number
  text: string
  fontSize: number
  anchor: 'start' | 'middle'
  ink?: string
}) {
  const w = text.length * fontSize * 0.56 + 6
  const left = anchor === 'middle' ? x - w / 2 : x - 3
  return (
    <>
      <rect
        x={left}
        y={y - fontSize * 0.65}
        width={w}
        height={fontSize * 1.3}
        rx={3}
        fill="#fff"
        fillOpacity={0.8}
      />
      <text
        x={x}
        y={y + fontSize * 0.35}
        textAnchor={anchor}
        fontSize={fontSize}
        fill={ink}
      >
        {text}
      </text>
    </>
  )
}

// The node lengths written on the drawing
// eslint-disable-next-line local/no-restricted-syntax -- drawn inside a frozen SVG figure
function SizeLabels({ model }: { model: GraphPaneModel }) {
  return (
    <g fontFamily={FONT.fontFamily}>
      {model.overlayLabels.sizes.map(({ key, node, text, x, y, color }) => (
        <g
          key={key}
          opacity={model.nodeFaded(node) ? DIMMED_OPACITY : undefined}
        >
          <Chip
            x={x}
            y={y}
            text={text}
            fontSize={10}
            anchor="middle"
            {...(color === undefined ? {} : { ink: abgrToCssRgba(color) })}
          />
        </g>
      ))}
    </g>
  )
}

// eslint-disable-next-line local/no-restricted-syntax -- drawn inside a frozen SVG figure
function RowLabels({ model }: { model: GraphPaneModel }) {
  return (
    <g fontFamily={FONT.fontFamily}>
      {model.visibleRowLabels.map(({ label, y, top }) => (
        <Chip
          key={y}
          x={10}
          y={top}
          text={label}
          fontSize={11}
          anchor="start"
        />
      ))}
    </g>
  )
}

// Each entry of a key line at its x on its line: whole, in order, and on to a
// new line where the next would pass `width`
export function wrappedKeyLine(rows: readonly KeyRow[], width: number) {
  const placed: { row: KeyRow; x: number; line: number }[] = []
  let x = 6
  let line = 0
  for (const row of rows) {
    if (x > 6 && x + row.width > width - 6) {
      x = 6
      line += 1
    }
    placed.push({ row, x, line })
    x += row.width + 14
  }
  return placed
}

// Each lifted walk in a panel of its own, its key as the panel's title
// eslint-disable-next-line local/no-restricted-syntax -- drawn inside a frozen SVG figure
function Facets({
  model,
  rasterize,
  idPrefix,
}: {
  model: GraphPaneModel
  rasterize: boolean
  idPrefix: string
}) {
  const panels = model.facetPanels
  const grid = model.facetGrid
  const place = model.facetPlacement
  if (!panels || !grid || !place) {
    return null
  }
  const { columns, width, height } = grid
  const keyY = grid.total + FACET_GAP_PX + 14
  const key = wrappedKeyLine(
    facetKeyRows(model).map((row, i) =>
      svgRow(row, `${idPrefix}-facet-key-${i}`),
    ),
    model.paneWidth,
  )
  return (
    <>
      <g transform={`translate(0 ${keyY})`}>
        {key.map(({ row, x, line }) => (
          <g key={row.key} transform={`translate(0 ${line * ROW_PX})`}>
            {row.draw(x)}
          </g>
        ))}
      </g>
      {panels.map((lift, i) => {
        const cell = place.cells[i]!
        const x = (cell % columns) * (width + FACET_GAP_PX)
        const y =
          Math.floor(cell / columns) * (FACET_TITLE_PX + height + FACET_GAP_PX)
        const walk = lift.walks[0]!
        const title = svgRow(walkKeyRow(model, walk), `${idPrefix}-facet-${i}`)
        return (
          <g key={walk.name} transform={`translate(${x} ${y})`}>
            <g transform={`translate(0 ${ROW_PX - 2})`}>{title.draw(6)}</g>
            <g transform={`translate(0 ${FACET_TITLE_PX})`}>
              <Body
                model={model}
                lift={lift}
                drawPaths={false}
                width={width}
                height={height}
                rasterize={rasterize}
              />
            </g>
          </g>
        )
      })}
    </>
  )
}

// The pane as the screen draws it, for the linear view's SVG export: the
// canvas's ink, the tube map and reference strip painters, and the SVG
// overlays the screen mounts over them. Hover and selection are left out.
export default function PaneSvg({
  model,
  rasterize = false,
  idPrefix,
}: {
  model: GraphPaneModel
  rasterize?: boolean
  idPrefix: string
}) {
  const width = model.paneWidth
  const height = model.canvasHeight
  const tubeMap = !!model.layoutResult?.tubeMap
  const opts = { rasterizeLayers: rasterize }
  const clipId = `${idPrefix}-drawing-clip`
  const clipped = model.followsWindow
  const clipWidth = model.showsKeyRule ? model.drawingWidth : width
  const clipTop = model.drawingCut?.top ?? 0
  return (
    <g data-testid="graph-pane-svg">
      {clipped ? (
        <defs>
          <clipPath id={clipId}>
            <rect width={clipWidth} height={height - clipTop} y={clipTop} />
          </clipPath>
        </defs>
      ) : null}
      <g clipPath={clipped ? `url(#${clipId})` : undefined}>
        {model.facetPanels ? (
          <Facets model={model} rasterize={rasterize} idPrefix={idPrefix} />
        ) : tubeMap ? (
          <PaintLayer
            width={width}
            height={height}
            opts={opts}
            paint={ctx => {
              paintTubeMap(canvasCtx(ctx), model, { highlightNode: null })
            }}
          />
        ) : (
          <Body
            model={model}
            lift={model.drawnHighlight}
            drawPaths={model.effectiveDrawPaths}
            width={width}
            height={height}
            rasterize={rasterize}
          />
        )}
        {/* in the screen's stacking order, bottom first */}
        {model.facetPanels ? null : (
          <>
            <HighlightSpans model={model} />
            <BubbleHalos model={model} />
            <GenePins model={model} />
            <SizeLabels model={model} />
            <LabelLayer model={model} />
            <WalkRowsOverlay model={model} vector />
            <RowLabels model={model} />
          </>
        )}
      </g>
      {model.showsKeyRule ? (
        <line
          data-testid="graph-key-rule"
          x1={clipWidth + 0.5}
          x2={clipWidth + 0.5}
          y2={height}
          stroke={PANE_RULE_CSS}
        />
      ) : null}
      {model.referenceStripShown ? (
        <PaintLayer
          width={width}
          height={height}
          opts={opts}
          paint={ctx => {
            paintReferenceStrip(canvasCtx(ctx), model, {
              lit: undefined,
              dpr: 1,
            })
          }}
        />
      ) : null}
      {model.facetPanels ? null : (
        <>
          <BubbleLeader model={model} pinnedOnly />
          {model.legendShown ? (
            <Keys model={model} idPrefix={idPrefix} />
          ) : null}
        </>
      )}
    </g>
  )
}
