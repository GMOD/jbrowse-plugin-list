import type { CSSProperties } from 'react'

// A key's section of the legend panel, and one row in it: a swatch beside its
// words
export const legendBoxStyle = {
  background: '#fff',
  padding: '3px 6px',
  fontSize: 11,
  lineHeight: '15px',
  whiteSpace: 'nowrap' as const,
}

const NOTE_INK = '#666'

// Kept whole where a group's rows run in columns
export const wholeRowStyle: CSSProperties = { breakInside: 'avoid' }

export const legendRowStyle = { display: 'flex', alignItems: 'center', gap: 5 }

// A row's words wrap at this, so a long row grows the key down, not across,
// and the key's column is no wider than its layout controls
export const LABEL_MAX_WIDTH_PX = 160
export const NOTE_MAX_WIDTH_PX = 190

// The least a key in a column measures across, a little over its widest
// rows: their words' 160 px after a 37 px swatch column, and the controls
// over them, 211 px. A layout is sized for the pane beside the column at
// the first measure, so without it a fresh open, measured at the controls
// before the key's rows were in at 214 px, laid out other positions than a
// pan handed over to the same cut (pan-steady at LPA and chr18:20.85 Mb).
// Before the first measure a layout is sized beside a column this wide
// (layoutFit)
export const KEY_MIN_WIDTH_PX = 216

export const legendLabelStyle: CSSProperties = {
  maxWidth: LABEL_MAX_WIDTH_PX,
  whiteSpace: 'normal',
  textWrap: 'pretty',
  lineHeight: '13px',
}

// The line under a row's words, such as a walk's coordinates, wrapped so a
// long one does not set the key's width. It wraps where the words over it
// do, whatever the swatch column indents it by: measured with that indent
// inside 180 px it had 138, and a ramp's range broke before its unit
//
// It is detail under the row's name, so it is set smaller and in the notes'
// grey: in the words' own size and ink three walks' coordinates were six of
// the key's nine dark lines. At 10 px a ramp's `160,525,011-160,655,012
// (130 kb)` also fits the one line
export const legendUnderStyle: CSSProperties = {
  boxSizing: 'content-box',
  maxWidth: LABEL_MAX_WIDTH_PX,
  whiteSpace: 'normal',
  overflowWrap: 'break-word',
  lineHeight: '13px',
  fontSize: 10,
  color: NOTE_INK,
}

// Where the hovered node sits on a walk, which stands in for that line while
// the pointer is on the node: in the words' ink, since it is what is being
// read
export const legendAtStyle: CSSProperties = { color: 'inherit' }

// A panel title's lines: the title's box holds two, so a third would be cut
export const legendOneLineStyle: CSSProperties = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  lineHeight: '13px',
}

// A line with no swatch, such as what the drawing folded away, its lines as
// close as a row's wrapped words and set off from the rows by the difference
export const legendNoteStyle: CSSProperties = {
  ...wholeRowStyle,
  color: NOTE_INK,
  maxWidth: NOTE_MAX_WIDTH_PX,
  whiteSpace: 'normal',
  lineHeight: '13px',
  padding: '1px 0',
}

export const HEADING_INK = '#6b7479'
export const HEADING_GAP_PX = 4

// A group's name over its rows, set apart by a gap unless it opens the key
export const legendHeadingStyle = {
  color: HEADING_INK,
  fontSize: 9.5,
  fontWeight: 600,
  letterSpacing: '0.06em',
  textTransform: 'uppercase' as const,
}

// What follows a row's name on its line, a walk's length: in the notes'
// grey, so the name leads
export const legendAsideStyle: CSSProperties = { color: NOTE_INK }
