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

export const legendRowStyle = { display: 'flex', alignItems: 'center', gap: 5 }

// A row's words wrap at this, so a long row grows the key down, not across,
// and the key's column is no wider than its layout controls
export const LABEL_MAX_WIDTH_PX = 160
export const NOTE_MAX_WIDTH_PX = 190
const UNDER_MAX_WIDTH_PX = 180

export const legendLabelStyle: CSSProperties = {
  maxWidth: LABEL_MAX_WIDTH_PX,
  whiteSpace: 'normal',
  textWrap: 'pretty',
  lineHeight: '13px',
}

// The line under a row's words, such as a walk's coordinates, wrapped so a
// long one does not set the key's width
export const legendUnderStyle: CSSProperties = {
  maxWidth: UNDER_MAX_WIDTH_PX,
  whiteSpace: 'normal',
  overflowWrap: 'break-word',
  lineHeight: '13px',
}

// A panel title's lines: the title's box holds two, so a third would be cut
export const legendOneLineStyle: CSSProperties = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  lineHeight: '13px',
}

// A line with no swatch, such as what the drawing folded away
export const legendNoteStyle: CSSProperties = {
  color: '#666',
  maxWidth: NOTE_MAX_WIDTH_PX,
  whiteSpace: 'normal',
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
