import {
  hollowDetailsBodyText,
  loadInFullText,
  loadedInFullText,
  loadingText,
} from '@jbrowse/bandage-core/abridgedKey'
import { Button, Paper, Typography } from '@mui/material'
import { observer } from 'mobx-react'
import { makeStyles } from 'tss-react/mui'

import { cannotLoad, hollowLabel, hollowTitle, loadsHere } from '../hollowWalks'
import { hollowPanes } from './hollowPanes'

import type { HollowWalkWidgetModel } from './index'

const useStyles = makeStyles()({
  paper: {
    padding: 16,
    margin: 8,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 8,
  },
})

// What a click on a hollow stretch opens: why only its length was read, where
// the stretch sits, and Load for a haplotype a Load can read, or in its place
// what would read it, the sentence above having said why not. Once the
// haplotype asked for is read in full it says so, once the drawing that reads
// it has landed. A pan away from every hollow stretch of it is no such read.
const HollowWalkWidget = observer(function HollowWalkWidget({
  model,
}: {
  model: HollowWalkWidgetModel
}) {
  const { classes } = useStyles()
  const { walk, bp, place } = model
  const pane = hollowPanes.get(model.pane)
  const haplotype = hollowLabel(walk)
  const held = pane?.hollowHaplotype(walk)
  const loading = pane?.loadingInFull === haplotype
  const reason =
    pane && held && !loadsHere(held)
      ? cannotLoad(held, pane.walkApp, pane.unreadError(walk))
      : undefined
  return (
    <Paper className={classes.paper} data-testid="graph-hollow-details">
      {pane?.hollowKnown && !held ? (
        <Typography>
          {loading
            ? loadingText(haplotype)
            : pane.readsInFull(haplotype)
              ? loadedInFullText(haplotype)
              : `${haplotype} has no length-only stretch in this view`}
        </Typography>
      ) : (
        <>
          {held ? (
            <Typography variant="subtitle1" component="h2">
              {hollowTitle(held, bp)}
            </Typography>
          ) : null}
          {held ? (
            <Typography variant="body2">
              {hollowDetailsBodyText(held.status)}
            </Typography>
          ) : null}
          {place ? <Typography variant="body2">{place}</Typography> : null}
          {reason ? (
            <Typography variant="body2" data-testid="graph-hollow-reason">
              {reason.under}
            </Typography>
          ) : pane && held ? (
            <Button
              variant="contained"
              size="small"
              disabled={loading}
              data-testid="graph-hollow-load"
              onClick={() => {
                pane.loadInFull(haplotype)
              }}
            >
              {loading ? loadingText(haplotype) : loadInFullText(haplotype)}
            </Button>
          ) : null}
        </>
      )}
    </Paper>
  )
})

export default HollowWalkWidget
