import React from 'react'

import { observer } from 'mobx-react'

import { useStyles } from './util'

import type { LinearGenomeViewModel } from '@jbrowse/plugin-linear-genome-view'

/** a band over one genome interval, positioned in the tracks container */
const Highlight = observer(function Highlight2({
  model,
  refName,
  start,
  end,
  color,
}: {
  model: LinearGenomeViewModel
  refName: string
  start: number
  end: number
  /** a landmark's colour; unset draws the hover band */
  color?: string
}) {
  const { classes } = useStyles()
  const s = model.bpToPx({ refName, coord: start })
  const e = model.bpToPx({ refName, coord: end })
  return s && e ? (
    <div
      className={classes.highlight}
      style={{
        left: Math.min(s.offsetPx, e.offsetPx) - model.offsetPx,
        width: Math.max(Math.abs(e.offsetPx - s.offsetPx), 4),
        ...(color === undefined
          ? {}
          : { background: `${color}33`, border: `1px solid ${color}` }),
      }}
    />
  ) : null
})

export default Highlight
