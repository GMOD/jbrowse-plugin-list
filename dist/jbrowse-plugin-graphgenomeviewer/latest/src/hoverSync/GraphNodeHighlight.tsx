import { getSession } from '@jbrowse/core/util'
import { alpha } from '@mui/material'
import { observer } from 'mobx-react'
import { makeStyles } from 'tss-react/mui'

import { graphViewHighlights } from './graphViewHighlights'

import type { HighlightRegion } from './graphViewHighlights'
import type { LinearGenomeViewModel } from '@jbrowse/plugin-linear-genome-view'

const LEADER_COLOR = '#c2185b'
const LEADER_GAP = 4

const useStyles = makeStyles()(theme => ({
  highlight: {
    height: '100%',
    position: 'absolute',
    background: alpha(theme.palette.primary.main, 0.08),
    borderLeft: `1px solid ${alpha(theme.palette.primary.main, 0.4)}`,
    borderRight: `1px solid ${alpha(theme.palette.primary.main, 0.4)}`,
    pointerEvents: 'none',
    zIndex: 10,
  },
  // A graph's leader bubble, an outline with no fill so the cells
  // inside keep their color: solid where a page pinned it, dashed where the
  // pointer leads, as the lines in the graph are
  pinned: {
    height: '100%',
    position: 'absolute',
    boxSizing: 'border-box',
    border: `2px solid ${LEADER_COLOR}`,
    pointerEvents: 'none',
    zIndex: 10,
  },
  leader: {
    height: '100%',
    position: 'absolute',
    boxSizing: 'border-box',
    border: `2px dashed ${LEADER_COLOR}`,
    pointerEvents: 'none',
    zIndex: 10,
  },
  // a pinned leader's name, above its outline's top
  label: {
    position: 'absolute',
    top: 2,
    left: '50%',
    transform: 'translateX(-50%)',
    whiteSpace: 'nowrap',
    fontSize: 11,
    lineHeight: '14px',
    padding: '0 3px',
    color: '#fff',
    background: LEADER_COLOR,
    borderRadius: 2,
  },
}))

// One band over the linear view for a hovered graph node. `getHighlightCoords`
// is the LGV's own projection — it canonicalizes the refName and floors the
// width to 3 px, so a pure insertion (a zero-length reference span) still shows
// as a mark rather than vanishing.
const Highlight = observer(function Highlight({
  model,
  region,
  kind,
  label,
}: {
  model: LinearGenomeViewModel
  region: HighlightRegion
  kind?: 'leader' | 'pinned'
  label?: string
}) {
  const { classes } = useStyles()
  const coords = model.getHighlightCoords(region)
  return coords ? (
    <div
      data-testid={
        kind === undefined ? 'graph-node-highlight' : `graph-${kind}-highlight`
      }
      className={kind === undefined ? classes.highlight : classes[kind]}
      // the leader's outline stands LEADER_GAP px outside the span, so even
      // a 3 px insertion keeps its cells in view inside it
      style={
        kind !== undefined
          ? {
              left: coords.left - LEADER_GAP,
              width: coords.width + 2 * LEADER_GAP,
            }
          : { left: coords.left, width: coords.width }
      }
    >
      {label ? <span className={classes.label}>{label}</span> : null}
    </div>
  ) : null
})

const GraphNodeHighlight = observer(function GraphNodeHighlight({
  model,
}: {
  model: LinearGenomeViewModel
}) {
  const { views } = getSession(model)
  return (
    <>
      {graphViewHighlights([...views], model.id, model.assemblyNames).map(
        ({ key, region, kind, label }) => (
          <Highlight
            key={`graph-hover-${key}`}
            model={model}
            region={region}
            kind={kind}
            label={label}
          />
        ),
      )}
    </>
  )
})

export default GraphNodeHighlight
