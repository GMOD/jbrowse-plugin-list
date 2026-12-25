import { observer } from 'mobx-react'
import { makeStyles } from 'tss-react/mui'

import { HEADING_INK, legendBoxStyle } from './legendStyles'

import type { SpecPath } from '../../graphSpec/specPath'

const INK = '#1c1c22'
const HOVER_PAPER = '#eef1f3'
const FOCUS_RING = '#1a56c4'

export const useKeyControlStyles = makeStyles()({
  row: {
    ...legendBoxStyle,
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    color: INK,
  },
  inline: { padding: 0, background: 'none' },
  // the last of its row, at the row's right end wherever the row before it
  // stops, so the key's switch holds still as the key comes and goes
  last: { marginLeft: 'auto' },
  // a layout's name no wider than the switch beside it, in full on hover
  clipped: {
    maxWidth: 64,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  // or in full under the switch, as wide as it is
  named: { flex: 1, textAlign: 'left', whiteSpace: 'nowrap' },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 3 },
  joined: {
    display: 'flex',
    '& > button + button': { marginLeft: -1 },
    '& > button:first-of-type': { borderRadius: '3px 0 0 3px' },
    '& > button:last-of-type': { borderRadius: '0 3px 3px 0' },
  },
  button: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    font: 'inherit',
    color: 'inherit',
    background: legendBoxStyle.background,
    border: `1px solid ${HEADING_INK}`,
    borderRadius: 3,
    padding: '0 5px',
    cursor: 'pointer',
    '&:hover': { background: HOVER_PAPER },
    '&:disabled': { color: HEADING_INK, cursor: 'default' },
    '&:focus-visible': {
      outline: `2px solid ${FOCUS_RING}`,
      outlineOffset: 1,
      position: 'relative',
      zIndex: 1,
    },
  },
  on: {
    color: legendBoxStyle.background,
    background: HEADING_INK,
    '&:hover': { background: HEADING_INK },
  },
})

export const MenuButton = observer(function MenuButton(
  props: React.ComponentProps<'button'>,
) {
  return <button type="button" {...props} />
})

// Draws the key or takes it away, column and all, from beside the controls
// that head it, so a key in the way goes without a trip to the plot's
// settings and comes back from where it went
export const KeySwitch = observer(function KeySwitch({
  model,
}: {
  model: {
    legendShown: boolean
    setShown: (part: SpecPath, on: boolean) => void
  }
}) {
  const { classes, cx } = useKeyControlStyles()
  const shown = model.legendShown
  return (
    <button
      type="button"
      className={cx(classes.button, classes.last, shown && classes.on)}
      aria-pressed={shown}
      title={shown ? 'Hide the key' : 'Show the key'}
      data-testid="graph-key-switch"
      onClick={() => {
        model.setShown(['legend'], !shown)
      }}
    >
      key
    </button>
  )
})
