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
  legendAsideStyle,
  legendAtStyle,
  legendBoxStyle,
  legendHeadingStyle,
  legendLabelStyle,
  legendNoteStyle,
  legendOneLineStyle,
  legendRowStyle,
  legendUnderStyle,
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
  onRemoveAsked,
}: {
  row: LegendRow
  at?: string
  hint?: string
  after?: ReactNode
  column?: number
  oneLine?: boolean
  bare?: boolean
  onRemoveAsked?: (haplotype?: string) => void
}) {
  // a <wbr> breaks even where `nowrap` holds
  const words = oneLine ? (text: string) => text : breakable
  const indent = {
    ...(oneLine ? legendOneLineStyle : legendUnderStyle),
    ...(column === undefined ? {} : { paddingLeft: column + 5 }),
  }
  return row.swatch ? (
    <div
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
    <div style={legendNoteStyle}>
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
    <div style={legendNoteStyle} title={row.title}>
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

// A key's groups, each from a section with a heading up to the next, cut
// into two runs whose taller is as short as it can be: the lines each takes,
// a row's line under it and a heading counted as lines. One run where there
// is one group
function twoRuns(sections: readonly DrawnSection[]) {
  const groups: DrawnSection[][] = []
  for (const section of sections) {
    const last = groups.at(-1)
    if (section.heading || !last) {
      groups.push([section])
    } else {
      last.push(section)
    }
  }
  const lines = (group: readonly DrawnSection[]) =>
    group.reduce(
      (sum, { rows, heading }) =>
        sum +
        (heading ? 1 : 0) +
        rows.reduce((n, row) => n + (row.under === undefined ? 1 : 2), 0),
      0,
    )
  const counts = groups.map(lines)
  const total = counts.reduce((a, b) => a + b, 0)
  let best = { at: groups.length, tallest: total }
  let before = 0
  for (let at = 1; at < groups.length; at++) {
    before += counts[at - 1]!
    const tallest = Math.max(before, total - before)
    if (tallest < best.tallest) {
      best = { at, tallest }
    }
  }
  return [groups.slice(0, best.at), groups.slice(best.at)]
    .map(run => run.flat())
    .filter(run => run.length > 0)
}

const runsStyle = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 14,
}

// Every key the drawing needs in one box, a section each, every line at one
// pitch: the sections the pane measures it for. A `bare` panel only takes
// room: no test ids, no hover readouts, nothing to click. `columns` lays its
// groups in two columns side by side, the taller as short as it can be, for
// a key wider than it is tall, as one in a corner of the drawing
export const LegendPanel = observer(function LegendPanel({
  model,
  sections,
  bare = false,
  columns = false,
}: {
  model: GraphPaneModel
  sections: ReturnType<typeof drawnLegendSections>
  bare?: boolean
  columns?: boolean
}) {
  if (sections.length === 0) {
    return null
  }
  const drawn = sections.map(section => ({
    ...section,
    rows: section.rows.map(row => screenRow(row, model.foldFollowsZoom)),
  }))
  const rows = drawn.flatMap(section => section.rows)
  const pitch = rowPitch(rows)
  const column = swatchColumn(rows)
  const sectionsOf = (run: typeof drawn) =>
    run.map(({ testid, rows, heading, spaced }, i) => (
      <Fragment key={testid}>
        {heading ? (
          <div
            style={{
              ...legendHeadingStyle,
              paddingTop: i === 0 ? 0 : HEADING_GAP_PX,
            }}
          >
            {heading}
          </div>
        ) : null}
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
  const runs = columns ? twoRuns(drawn) : [drawn]
  return (
    <div style={{ ...legendBoxStyle, lineHeight: `${pitch}px` }}>
      {runs.length > 1 ? (
        <div
          style={runsStyle}
          data-testid={bare ? undefined : 'graph-key-runs'}
        >
          {runs.map(run => (
            <div key={run[0]!.testid}>{sectionsOf(run)}</div>
          ))}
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
