import React from 'react'

import {
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material'
import { observer } from 'mobx-react'
import { foldseekHits, getStructureUrlFromTarget } from 'p2s_mapper'
import { makeStyles } from 'tss-react/mui'

import ExternalLink from '../../components/ExternalLink'
import { foldseekTarget } from '../utils/foldseekTarget'
import FoldseekActionMenu from './FoldseekActionMenu'

import type { LaunchingGenomeView } from '../utils/genomeView'
import type { FlattenedHit } from './FoldseekActionMenu'
import type { AbstractSessionModel, Feature } from '@jbrowse/core/util'
import type { FoldseekResult } from 'p2s_mapper'

const useStyles = makeStyles()(theme => ({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  tableContainer: {
    maxHeight: 400,
  },
  headerCell: {
    fontWeight: 'bold',
    backgroundColor:
      theme.palette.mode === 'dark'
        ? theme.palette.grey[900]
        : theme.palette.grey[100],
  },
  noResults: {
    padding: 16,
    textAlign: 'center',
  },
  targetId: {
    fontFamily: 'monospace',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
}))

const MAX_HITS = 100

const FoldseekTarget = observer(function FoldseekTarget({
  target,
  db,
}: {
  target: string
  db: string
}) {
  const { classes } = useStyles()
  const { label, href, description } = foldseekTarget(target, db)
  return (
    <>
      {href ? (
        <ExternalLink href={href} variant="body2" className={classes.targetId}>
          {label}
        </ExternalLink>
      ) : (
        <span className={classes.targetId}>{label}</span>
      )}
      {description ? (
        <Typography variant="body2" color="textSecondary">
          {description}
        </Typography>
      ) : null}
    </>
  )
})

function flattenResults(results: FoldseekResult): FlattenedHit[] {
  return foldseekHits(results)
    .map(hit => ({
      ...hit,
      structureUrl: getStructureUrlFromTarget(hit.target, hit.db),
    }))
    .toSorted((a, b) => (a.eval ?? Infinity) - (b.eval ?? Infinity))
}

const FoldseekResultsTable = observer(function FoldseekResultsTable({
  results,
  session,
  view,
  feature,
  selectedTranscript,
  userProvidedTranscriptSequence,
  onClose,
}: {
  results: FoldseekResult
  session: AbstractSessionModel
  view: LaunchingGenomeView
  feature: Feature
  selectedTranscript?: Feature
  userProvidedTranscriptSequence?: string
  onClose: () => void
}) {
  const { classes } = useStyles()
  const allHits = flattenResults(results)
  const flatHits = allHits.slice(0, MAX_HITS)
  // The server answers a search by sequence with 0 for every hit, a 99%
  // identical one too (all 495 for a sea turtle's SOD1, 2026-12-27)
  const hasProb = allHits.some(hit => !!hit.prob)

  if (flatHits.length === 0) {
    return (
      <Paper className={classes.noResults}>
        <Typography>No similar structures found</Typography>
      </Paper>
    )
  }

  return (
    <div className={classes.root}>
      <Typography variant="subtitle2">
        Found {allHits.length} similar structures
        {allHits.length > flatHits.length
          ? ` (showing top ${flatHits.length})`
          : ''}
      </Typography>
      <TableContainer component={Paper} className={classes.tableContainer}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell className={classes.headerCell}>Database</TableCell>
              <TableCell className={classes.headerCell}>Target</TableCell>
              <TableCell className={classes.headerCell}>Organism</TableCell>
              {hasProb ? (
                <TableCell className={classes.headerCell}>
                  <Tooltip title="Foldseek's estimated probability that the hit is a true structural homolog">
                    <span>Prob</span>
                  </Tooltip>
                </TableCell>
              ) : null}
              <TableCell className={classes.headerCell}>
                <Tooltip title="Percentage of aligned residues whose amino acid is identical; structural hits are often low here">
                  <span>Seq. Id.</span>
                </Tooltip>
              </TableCell>
              <TableCell className={classes.headerCell}>Coverage</TableCell>
              <TableCell className={classes.headerCell}>
                <Tooltip title="Hits of this score expected by chance in a database this size; smaller is stronger">
                  <span>E-value</span>
                </Tooltip>
              </TableCell>
              <TableCell className={classes.headerCell}>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {flatHits.map((hit, idx) => (
              <TableRow key={`${hit.db}-${hit.target}-${idx}`}>
                <TableCell>{hit.db}</TableCell>
                <TableCell>
                  <FoldseekTarget target={hit.target} db={hit.db} />
                </TableCell>
                <TableCell>{hit.taxName ?? '-'}</TableCell>
                {hasProb ? (
                  <TableCell>
                    {hit.prob != null ? `${(hit.prob * 100).toFixed(1)}%` : '-'}
                  </TableCell>
                ) : null}
                <TableCell>
                  {hit.seqId != null ? `${hit.seqId.toFixed(1)}%` : '-'}
                </TableCell>
                <TableCell>
                  {hit.alnLength != null && hit.qLen != null
                    ? `${((hit.alnLength / hit.qLen) * 100).toFixed(1)}%`
                    : '-'}
                </TableCell>
                <TableCell>
                  {hit.eval != null ? hit.eval.toExponential(2) : '-'}
                </TableCell>
                <TableCell>
                  <FoldseekActionMenu
                    hit={hit}
                    session={session}
                    view={view}
                    feature={feature}
                    selectedTranscript={selectedTranscript}
                    userProvidedTranscriptSequence={
                      userProvidedTranscriptSequence
                    }
                    onClose={onClose}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  )
})

export default FoldseekResultsTable
