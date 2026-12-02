import React, { useState } from 'react'

import { readConfObject } from '@jbrowse/core/configuration'
import { getSession, getTrackName } from '@jbrowse/core/util'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material'
import { observer } from 'mobx-react'

import { trackConfigNode } from '../../trackConfigNode'
import { trackColorSetting } from '../color/genomeTrackColor'
import { colorColumn } from '../color/setting'
import { isFeatureFieldName } from '../featureFields'
import { parseCuts } from '../parseCuts'
import { filterColumns } from '../residueFilter'
import { isFilterMark, markColumns } from '../residueMarks'

import type { LookupOp } from '../color/setting'
import type { JBrowsePluginProteinViewModel } from '../model'

// distinct needs a field for any track, which the dialog asks only of a
// variant track
const DIALOG_OPS = ['mean', 'max', 'min', 'count'] as const

const STAT_LABELS: Record<(typeof DIALOG_OPS)[number], string> = {
  mean: 'Mean of the three bases',
  max: 'Highest of the three bases',
  min: 'Lowest of the three bases',
  count: 'How many features fall on the codon',
}

const TRACK_TYPES = new Set([
  'QuantitativeTrack',
  'VariantTrack',
  'FeatureTrack',
])

const GenomeTrackColorDialog = observer(function GenomeTrackColorDialog({
  model,
  handleClose,
}: {
  model: JBrowsePluginProteinViewModel
  handleClose: () => void
}) {
  const session = getSession(model)
  const assemblyName = model.structures.find(s => s.connectedView)
    ?.connectedView?.assemblyNames[0]
  const assembly = assemblyName
    ? session.assemblyManager.get(assemblyName)
    : undefined
  const assemblyNames = new Set([
    ...(assemblyName ? [assemblyName] : []),
    ...(assembly ? [assembly.name, ...assembly.aliases] : []),
  ])
  const tracks = session.tracks
    .filter(entry => TRACK_TYPES.has(entry.type))
    .filter(entry => {
      const conf = trackConfigNode(session, entry)
      return (
        conf !== undefined &&
        (assemblyNames.size === 0 ||
          readConfObject(conf, 'assemblyNames').some((n: string) =>
            assemblyNames.has(n),
          ))
      )
    })
    .map(entry => ({
      trackId: entry.trackId,
      type: entry.type,
      name: getTrackName(entry, session),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
  const { colorSetting } = model
  const column = colorColumn(colorSetting)
  const current = column?.kind === 'track' ? column : undefined
  const written = current ? colorSetting.encoding.color?.scale : undefined
  const [trackId, setTrackId] = useState(current?.step.from.trackId ?? '')
  const [stat, setStat] = useState<LookupOp>(
    DIALOG_OPS.find(op => op === current?.aggregate.op) ?? 'mean',
  )
  const [scale, setScale] = useState<'linear' | 'threshold'>(
    written?.type === 'threshold' ? 'threshold' : 'linear',
  )
  const [cutsText, setCutsText] = useState(
    written?.type === 'threshold' ? (written.domain ?? []).join(', ') : '',
  )
  const storedScoreField = (picked: string) => {
    const field =
      current?.step.from.trackId === picked
        ? current.aggregate.field
        : undefined
    return field === undefined || field === 'score' ? '' : field
  }
  const [scoreFieldText, setScoreFieldText] = useState(
    storedScoreField(trackId),
  )
  const [scoreFieldTouched, setScoreFieldTouched] = useState(false)
  const cuts = parseCuts(cutsText)
  const cutsInvalid = scale === 'threshold' && !cuts
  const asksScoreField =
    stat !== 'count' &&
    tracks.find(t => t.trackId === trackId)?.type === 'VariantTrack'
  const scoreFieldInvalid =
    asksScoreField && !isFeatureFieldName(scoreFieldText.trim())
  const scoreFieldProblem =
    scoreFieldInvalid && scoreFieldTouched
      ? scoreFieldText.trim() === ''
        ? "Name the field holding each variant's number, such as INFO.AF"
        : 'A field name such as INFO.AF, not a jexl: expression'
      : undefined
  return (
    <Dialog open onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>Color by a genome track</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Each residue takes the track&apos;s scores under its codon on the
          genome view&apos;s assembly
          {assemblyName ? ` (${assemblyName})` : ''}.{' '}
          {stat === 'count'
            ? 'A residue no feature falls on reads 0.'
            : 'Residues with no score are grey.'}
        </Typography>
        <TextField
          select
          fullWidth
          label="Track"
          value={trackId}
          onChange={e => {
            setTrackId(e.target.value)
            setScoreFieldText(storedScoreField(e.target.value))
            setScoreFieldTouched(false)
          }}
          helperText={
            tracks.length === 0
              ? 'This session has no quantitative, variant or feature track on the genome view’s assembly'
              : undefined
          }
          sx={{ mb: 2 }}
        >
          {tracks.map(t => (
            <MenuItem key={t.trackId} value={t.trackId}>
              {t.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          fullWidth
          label="Score per residue"
          value={stat}
          onChange={e => {
            const chosen = DIALOG_OPS.find(s => s === e.target.value)
            if (chosen) {
              setStat(chosen)
            }
          }}
        >
          {DIALOG_OPS.map(s => (
            <MenuItem key={s} value={s}>
              {STAT_LABELS[s]}
            </MenuItem>
          ))}
        </TextField>
        {asksScoreField ? (
          <TextField
            fullWidth
            label="Score field"
            placeholder="INFO.AF"
            value={scoreFieldText}
            error={scoreFieldProblem !== undefined}
            helperText={
              scoreFieldProblem ??
              "The field holding each variant's number, such as INFO.AF"
            }
            onChange={e => {
              setScoreFieldText(e.target.value)
              setScoreFieldTouched(true)
            }}
            sx={{ mt: 2 }}
          />
        ) : null}
        <TextField
          select
          fullWidth
          label="Scale"
          value={scale}
          onChange={e => {
            setScale(e.target.value as 'linear' | 'threshold')
          }}
          sx={{ mt: 2 }}
        >
          <MenuItem value="linear">Continuous, light to dark</MenuItem>
          <MenuItem value="threshold">Thresholds</MenuItem>
        </TextField>
        {scale === 'threshold' ? (
          <TextField
            fullWidth
            label="Cuts, lowest first"
            placeholder="-1.328, -0.748"
            value={cutsText}
            error={cutsInvalid}
            helperText={
              cutsInvalid
                ? 'Numbers, each above the last'
                : 'Each interval takes a color of its own, lowest first'
            }
            onChange={e => {
              setCutsText(e.target.value)
            }}
            sx={{ mt: 2 }}
          />
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!trackId || cutsInvalid || scoreFieldInvalid}
          onClick={() => {
            model.chooseColor(
              trackColorSetting(colorSetting, {
                trackId,
                stat,
                scoreField: asksScoreField ? scoreFieldText.trim() : undefined,
                cuts: scale === 'threshold' ? cuts : undefined,
                filtered: [
                  ...model.structures.flatMap(structure =>
                    filterColumns(structure.filter),
                  ),
                  ...(model.marks ?? [])
                    .filter(isFilterMark)
                    .flatMap(markColumns),
                ],
              }),
            )
            handleClose()
          }}
        >
          Color
        </Button>
      </DialogActions>
    </Dialog>
  )
})

export default GenomeTrackColorDialog
