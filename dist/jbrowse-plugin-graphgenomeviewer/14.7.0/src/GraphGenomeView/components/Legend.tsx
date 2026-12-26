import { ALWAYS_IN_FULL_TEXT } from '@jbrowse/bandage-core/abridgedKey'
import { Tooltip } from '@mui/material'
import { observer } from 'mobx-react'
import { Fragment } from 'react'

import {
  countWords,
  rowPitch,
  screenAt,
  screenRow,
  swatchColumn,
} from '../legendSections'
import { LegendSwatchView } from './LegendSwatch'
import {
  HEADING_GAP_PX,
  LABEL_MAX_WIDTH_PX,
  NOTE_MAX_WIDTH_PX,
  legendAsideStyle,
  legendAtStyle,
  legendBoxStyle,
  legendHeadingStyle,
  legendLabelStyle,
  legendNoteStyle,
  legendOneLineStyle,
  legendRowStyle,
  legendUnderStyle,
  wholeRowStyle,
} from './legendStyles'

import type { LegendRow, drawnLegendSections } from '../legendSections'
import type { GraphPaneModel } from '../model'
import type { ReactNode } from 'react'

// One row: its swatch then its words, or a note with neither.
// `at`, where the hovered node sits on a walk, stands in for the line under
// it. A `column` centres the swatch in a slot that wide and indents the line
// under to the words. A `oneLine` row, a panel's title, runs as wide as its
// box instead of wrapping to the key column's width. A `bare` row only takes
// room, naming nothing a test or a reader picks out.
export const LegendRowView = observer(function LegendRowView({
  row,
  at,
  hint,
  after,
  column,
  oneLine = false,
  bare = false,
  stuck = false,
  onRemoveAsked,
}: {
  row: LegendRow
  at?: string
  hint?: string
  after?: ReactNode
  column?: number
  oneLine?: boolean
  bare?: boolean
  stuck?: boolean
  onRemoveAsked?: (haplotype?: string) => void
}) {
  // a <wbr> breaks even where `nowrap` holds
  const words = oneLine ? (text: string) => text : breakable
  const indent = {
    ...(oneLine ? legendOneLineStyle : legendUnderStyle),
    ...(column === undefined ? {} : { paddingLeft: column + 5 }),
  }
  const noteStyle = stuck
    ? { ...legendNoteStyle, breakBefore: 'avoid' as const }
    : legendNoteStyle
  return row.swatch ? (
    <div
      style={wholeRowStyle}
      title={
        [row.title, oneLine ? row.under : undefined, hint]
          .filter(Boolean)
          .join(' · ') || undefined
      }
    >
      <div style={legendRowStyle}>
        <span
          style={{
            display: 'flex',
            flex: 'none',
            justifyContent: 'center',
            width: column,
          }}
        >
          <LegendSwatchView swatch={row.swatch} />
        </span>
        <span style={oneLine ? legendOneLineStyle : legendLabelStyle}>
          {row.strong ? <strong>{row.strong}</strong> : null}
          {row.aside === undefined ? null : at ? (
            <span data-testid="graph-walk-at"> · {at}</span>
          ) : (
            <span style={legendAsideStyle}> · {row.aside}</span>
          )}
          {row.label}
        </span>
        {row.sizer === undefined ? null : (
          <span style={countCellStyle}>
            <span
              style={sizerStyle}
              aria-hidden
              data-testid={bare ? undefined : 'graph-key-sizer'}
            >
              {countWords(row.sizer)}
            </span>
            <span
              style={countStyle}
              data-testid={bare ? undefined : 'graph-key-count'}
            >
              {countWords(row.count)}
            </span>
          </span>
        )}
        {after}
      </div>
      {row.aside !== undefined ? null : at ? (
        <div
          style={oneLine ? indent : { ...indent, ...legendAtStyle }}
          data-testid="graph-walk-at"
        >
          {words(at)}
        </div>
      ) : row.under === undefined ? null : (
        <div style={indent}>{row.under ? words(row.under) : '\u00a0'}</div>
      )}
    </div>
  ) : row.asked && !bare ? (
    <div style={noteStyle}>
      <span style={askedStyle}>{ALWAYS_IN_FULL_TEXT}</span>
      {row.asked.map(({ name, text, remove }) => (
        <Fragment key={text}>
          {' '}
          <span style={askedStyle} data-testid="graph-asked-in-full">
            {text}
            <Tooltip title={remove}>
              <button
                type="button"
                style={removeStyle}
                aria-label={remove}
                onClick={() => {
                  onRemoveAsked?.(name)
                }}
              >
                ×
              </button>
            </Tooltip>
          </span>
        </Fragment>
      ))}
    </div>
  ) : (
    <div style={noteStyle} title={row.title}>
      {row.label}
      {row.under === undefined ? null : <div>{row.under || '\u00a0'}</div>}
    </div>
  )
})

// The list's heading, and each asked-for haplotype with its ×, kept on one
// line, so the list breaks between them
const askedStyle = { whiteSpace: 'pre' as const }

const removeStyle = {
  pointerEvents: 'auto' as const,
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  padding: '0 2px',
  font: 'inherit',
}

// The count and its sizer share one cell, which the sizer's words make as
// wide as the count can come to, so the count widens the key as much with
// no label placed as with every one; it clips past that, and no wider
const countCellStyle = { display: 'grid' }
const sizerStyle = { gridArea: '1 / 1', visibility: 'hidden' as const }
const countStyle = {
  gridArea: '1 / 1',
  width: 0,
  minWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const closeStyle = {
  pointerEvents: 'auto' as const,
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  padding: '0 2px',
  font: 'inherit',
  textDecoration: 'underline',
}

type DrawnSection = ReturnType<typeof drawnLegendSections>[number]

const RUN_GAP_PX = 16

// Text at 11 px, a heading at 9.5 px in capitals, and a line of a row's words
// or of a note, which wrap at these
const CHAR_PX = 6
const HEADING_CHAR_PX = 7.2
const SWATCH_GAP_PX = 5
// The lines a key in columns may stand whatever the width: under it, the marks
// of a wide track broke into three columns, two with no heading over them
const FLAT_LINES = 5

const linesOf = (px: number, wrap: number) => Math.max(1, Math.ceil(px / wrap))

function rowSize({ swatch, strong = '', label, under, sizer }: LegendRow) {
  const words = (strong.length + label.length) * CHAR_PX
  const wrap = swatch ? LABEL_MAX_WIDTH_PX : NOTE_MAX_WIDTH_PX
  const detail = under === undefined ? 0 : under.length * CHAR_PX
  return {
    lines:
      linesOf(words, wrap) +
      (under === undefined ? 0 : linesOf(detail, LABEL_MAX_WIDTH_PX)),
    px:
      Math.max(Math.min(words, wrap), Math.min(detail, LABEL_MAX_WIDTH_PX)) +
      (sizer === undefined ? 0 : countWords(sizer).length * CHAR_PX),
    note: !swatch,
  }
}

// Whether a row keeps to the column of the one over it: a note, grey words with
// no swatch, reads as a heading over the swatches at the top of a column. One
// under another note does not hold to it, or a run of them stands as tall as
// they all are
const sticks = (row: LegendRow, over: LegendRow | undefined) =>
  !row.swatch && !!over?.swatch

// The width a key in columns lies in, the most columns, and whether a group
// taller than the rest breaks into columns of its own
export interface KeySpace {
  px: number
  most: number
  splits: boolean
}

// Sections from one with a heading up to the next, their rows in `columns`
export interface KeyGroup {
  sections: DrawnSection[]
  columns: number
}

// The columns rows of these lines take, in order, none taller than `room`
function columnsWithin(lines: readonly number[], room: number) {
  let columns = 1
  let held = 0
  for (const n of lines) {
    if (held > 0 && held + n > room) {
      columns++
      held = 0
    }
    held += n
  }
  return columns
}

function sizedGroup(sections: DrawnSection[], swatchPx: number) {
  const lines: number[] = []
  let last: LegendRow | undefined
  let px = (sections[0]?.heading?.length ?? 0) * HEADING_CHAR_PX
  for (const row of sections.flatMap(section => section.rows)) {
    const size = rowSize(row)
    if (sticks(row, last)) {
      lines[lines.length - 1]! += size.lines
    } else {
      lines.push(size.lines)
    }
    last = row
    px = Math.max(px, size.px + (size.note ? 0 : swatchPx + SWATCH_GAP_PX))
  }
  return {
    sections,
    heading: sections[0]?.heading ? 1 : 0,
    lines,
    total: lines.reduce((sum, n) => sum + n, 0),
    px,
  }
}

// A key's groups laid in order in columns side by side, as flat as `space`
// lets them lie. The two thicknesses, which read as a pair, stay in one column
export function keyRuns(
  sections: readonly DrawnSection[],
  { px, most, splits }: KeySpace,
): KeyGroup[][] {
  const swatchPx = swatchColumn(sections.flatMap(section => section.rows))
  const grouped: DrawnSection[][] = []
  for (const section of sections) {
    const last = grouped.at(-1)
    if (section.heading || !last) {
      grouped.push([section])
    } else {
      last.push(section)
    }
  }
  const blocks: ReturnType<typeof sizedGroup>[][] = []
  for (const group of grouped) {
    const sized = sizedGroup(group, swatchPx)
    const last = blocks.at(-1)
    if (
      last &&
      group[0]?.testid === 'graph-link-width-legend' &&
      last.at(-1)?.sections[0]?.testid === 'graph-width-legend'
    ) {
      last.push(sized)
    } else {
      blocks.push([sized])
    }
  }
  const lay = (room: number) => {
    const runs: { groups: KeyGroup[]; held: number; px: number }[] = []
    for (const block of blocks) {
      const groups = block.map(({ sections, heading, lines }) => ({
        sections,
        columns:
          splits && block.length === 1
            ? columnsWithin(lines, room - heading)
            : 1,
      }))
      const tall = block.reduce(
        (sum, { heading, total }, i) =>
          sum + (groups[i]!.columns > 1 ? room : heading + total),
        0,
      )
      const across = block.reduce((most, { px }, i) => {
        const { columns } = groups[i]!
        return Math.max(most, columns * (px + RUN_GAP_PX) - RUN_GAP_PX)
      }, 0)
      const last = runs.at(-1)
      if (last && last.held + tall <= room) {
        last.groups = last.groups.concat(groups)
        last.held += tall
        last.px = Math.max(last.px, across)
      } else {
        runs.push({ groups, held: tall, px: across })
      }
    }
    return runs
  }
  const total = blocks
    .flat()
    .reduce((sum, { heading, total }) => sum + heading + total, 0)
  const fits = (room: number) => {
    const runs = lay(room)
    return (
      runs.length <= most &&
      runs.every(run => run.held <= room) &&
      runs.reduce((sum, run) => sum + run.px + RUN_GAP_PX, -RUN_GAP_PX) <= px
    )
  }
  let room = Math.min(FLAT_LINES, total)
  while (room < total && !fits(room)) {
    room++
  }
  return lay(room).map(run => run.groups)
}

// The layout switch across, its two rows one over the other
const CONTROLS_PX = 160
const pinnedStyle = { alignSelf: 'flex-end', flex: 'none', marginLeft: 'auto' }
// as much paper under the last row as over the first heading
const stripBoxStyle = { padding: '4px 8px 7px' }

const runsStyle = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: RUN_GAP_PX,
}

// Every key the drawing needs in one box, a section each, every line at one
// pitch: the sections the pane measures it for. A `bare` panel only takes
// room: no test ids, no hover readouts, nothing to click. `columns` lays its
// groups in columns side by side, the tallest as short as it can be, for
// a key wider than it is tall, as one in a corner of the drawing. `controls`,
// the layout switch, stand in the bottom right corner, in one place whatever
// layout they pick, or over the rows where the width holds only them
export const LegendPanel = observer(function LegendPanel({
  model,
  sections,
  bare = false,
  columns = false,
  controls,
}: {
  model: GraphPaneModel
  sections: ReturnType<typeof drawnLegendSections>
  bare?: boolean
  columns?: boolean
  controls?: ReactNode
}) {
  if (sections.length === 0 && !controls) {
    return null
  }
  const drawn = sections.map(section => ({
    ...section,
    rows: section.rows.map(row => screenRow(row, model.foldFollowsZoom)),
  }))
  const rows = drawn.flatMap(section => section.rows)
  const pitch = rowPitch(rows)
  const column = swatchColumn(rows)
  const stuck = new Set(
    rows.filter((row, i) => sticks(row, rows[i - 1])).map(row => row.key),
  )
  const headingOf = (heading: string | undefined, first: boolean) =>
    heading ? (
      <div
        style={{
          ...legendHeadingStyle,
          paddingTop: first ? 0 : HEADING_GAP_PX,
        }}
      >
        {heading}
      </div>
    ) : null
  const sectionsOf = (run: typeof drawn, headed = true) =>
    run.map(({ testid, rows, heading, spaced }, i) => (
      <Fragment key={testid}>
        {headed ? headingOf(heading, i === 0) : null}
        <div
          data-testid={bare ? undefined : testid}
          style={spaced ? { paddingTop: HEADING_GAP_PX } : undefined}
        >
          {rows.map(row => (
            <LegendRowView
              key={row.key}
              row={row}
              column={column}
              bare={bare}
              stuck={columns && stuck.has(row.key)}
              onRemoveAsked={model.showLengthOnly}
              at={
                row.walk && !bare
                  ? screenAt(row.walk, model.hoveredOn(row.walk))
                  : undefined
              }
              after={
                row.closesBubble && bare ? (
                  <span style={closeStyle}>close</span>
                ) : row.closesBubble ? (
                  <button
                    type="button"
                    style={closeStyle}
                    data-testid="graph-close-bubble"
                    onClick={() => {
                      model.closeBubbles()
                    }}
                  >
                    close
                  </button>
                ) : null
              }
            />
          ))}
        </div>
      </Fragment>
    ))
  const space = model.keySpace
  const beside = space.px - CONTROLS_PX - RUN_GAP_PX
  const pinned = !!controls && beside >= CONTROLS_PX
  const runs = columns
    ? keyRuns(drawn, controls && pinned ? { ...space, px: beside } : space)
    : []
  return (
    <div
      style={{
        ...legendBoxStyle,
        ...(columns ? stripBoxStyle : {}),
        lineHeight: `${pitch}px`,
      }}
    >
      {pinned ? null : controls}
      {columns ? (
        <div
          style={runsStyle}
          data-testid={bare ? undefined : 'graph-key-runs'}
        >
          {runs.map(run => (
            <div key={run[0]!.sections[0]!.testid}>
              {run.map(({ sections, columns }, i) => (
                <Fragment key={sections[0]!.testid}>
                  {headingOf(sections[0]!.heading, i === 0)}
                  <div
                    style={
                      columns > 1
                        ? { columnCount: columns, columnGap: RUN_GAP_PX }
                        : undefined
                    }
                  >
                    {sectionsOf(sections, false)}
                  </div>
                </Fragment>
              ))}
            </div>
          ))}
          {pinned ? <div style={pinnedStyle}>{controls}</div> : null}
        </div>
      ) : (
        sectionsOf(drawn)
      )}
    </div>
  )
})

// A line that may break after a colon or a hyphen, so a walk's
// `contig:start-end` wraps between its parts and not inside a number, and
// never inside brackets, so a range's `(33 kb)` keeps its unit
const breakable = (text: string) =>
  text
    .replaceAll(/\([^()]*\)/g, bracketed => bracketed.replaceAll(' ', '\u00a0'))
    .split(/(?<=[:-])/)
    .flatMap((part, i) => (i > 0 ? [<wbr key={i} />, part] : [part]))
