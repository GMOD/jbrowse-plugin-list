import React, { useState } from 'react'

import { ErrorMessage } from '@jbrowse/core/ui'
import { Button, Menu, MenuItem } from '@mui/material'
import { observer } from 'mobx-react'
import {
  caCoordsToPdb,
  getConfidenceUrlFromTarget,
  getUniprotIdFromAlphaFoldTarget,
  hasValidCaCoords,
} from 'p2s_mapper'

import { useSafeLaunch } from '../hooks/useSafeLaunch'
import {
  PROTEIN_LAUNCH_LABELS,
  getConditionalProteinLaunches,
  launch3DProteinView,
} from '../utils/launchViewUtils'
import { getLaunchSideBySide } from '../utils/sideBySide'

import type { LaunchingGenomeView } from '../utils/genomeView'
import type { AbstractSessionModel, Feature } from '@jbrowse/core/util'
import type { FoldseekHit } from 'p2s_mapper'

export interface FlattenedHit extends FoldseekHit {
  structureUrl?: string
}

const FoldseekActionMenu = observer(function FoldseekActionMenu({
  hit,
  session,
  view,
  feature,
  selectedTranscript,
  userProvidedTranscriptSequence,
  onClose,
}: {
  hit: FlattenedHit
  session: AbstractSessionModel
  view: LaunchingGenomeView
  feature: Feature
  selectedTranscript?: Feature
  userProvidedTranscriptSequence?: string
  onClose: () => void
}) {
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null)
  const open = Boolean(anchorEl)

  const uniprotId = getUniprotIdFromAlphaFoldTarget(hit.target)

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget)
  }

  const handleMenuClose = () => {
    setAnchorEl(null)
  }

  const { runLaunch, launchError, launching } = useSafeLaunch(
    onClose,
    handleMenuClose,
  )

  const baseParams = { session, view, feature, selectedTranscript, uniprotId }

  const handleLaunch3D = runLaunch(() => {
    // Use tCa coordinates to generate PDB data if no URL is available
    const pdbData =
      !hit.structureUrl && hasValidCaCoords(hit)
        ? caCoordsToPdb(hit.tCa, hit.tSeq, 'A', hit.target)
        : undefined
    return launch3DProteinView({
      ...baseParams,
      sources: [{ url: hit.structureUrl, data: pdbData }],
      userProvidedTranscriptSequence,
    })
  })

  const { launch1D } = getConditionalProteinLaunches({
    ...baseParams,
    confidenceUrl: getConfidenceUrlFromTarget(hit.target),
    // as its 3D launch: the stored preference, read at click
    sideBySide: getLaunchSideBySide,
  })

  const canLoad = !!hit.structureUrl || hasValidCaCoords(hit)
  if (!canLoad) {
    return <span>-</span>
  }

  return (
    <>
      {launchError ? <ErrorMessage error={launchError} /> : null}
      <Button
        size="small"
        variant="outlined"
        disabled={launching}
        onClick={launch1D ? handleClick : handleLaunch3D}
      >
        Load
      </Button>
      {launch1D ? (
        <Menu anchorEl={anchorEl} open={open} onClose={handleMenuClose}>
          <MenuItem
            data-testid="protein-launch-option-3d"
            onClick={handleLaunch3D}
          >
            {PROTEIN_LAUNCH_LABELS['3d']}
          </MenuItem>
          <MenuItem
            data-testid="protein-launch-option-1d"
            onClick={runLaunch(launch1D)}
          >
            {PROTEIN_LAUNCH_LABELS['1d']}
          </MenuItem>
        </Menu>
      ) : null}
    </>
  )
})

export default FoldseekActionMenu
