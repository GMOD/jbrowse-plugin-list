import { laneFieldOf } from '@jbrowse/bandage-core/grammar/resolve'
import {
  WALK_COLOR_FIELDS,
  WALK_COLOR_SCHEMES,
} from '@jbrowse/bandage-core/grammar/spec'
import { WALK_FIELDS, WALK_SCHEMES } from '@jbrowse/bandage-core/walkEncoding'
import { Dialog } from '@jbrowse/core/ui'
import {
  Button,
  DialogActions,
  DialogContent,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material'
import { observer } from 'mobx-react'

import { picksOf } from '../pickColors'

import type { GraphPaneModel } from '../model'
import type { WalkColorField } from '@jbrowse/bandage-core/grammar/spec'
import type { WalkScheme } from '@jbrowse/bandage-core/walkEncoding'

// the grammar's walk colour fields and schemes, each named as the walk
// encoding labels it
const FIELD_CHOICES = WALK_COLOR_FIELDS.map(value => ({
  value,
  label: WALK_FIELDS.find(f => laneFieldOf(f.value) === value)?.label ?? value,
}))

const SCHEME_CHOICES = WALK_COLOR_SCHEMES.map(value => ({
  value,
  label: WALK_SCHEMES.find(s => s.value === value)?.label ?? value,
}))

type HighlightColors = Pick<
  GraphPaneModel,
  'drawnWalks' | 'walkLabel' | 'setWalkColor'
>

const HighlightColorDialog = observer(function HighlightColorDialog({
  model,
  onClose,
}: {
  model: HighlightColors
  onClose: () => void
}) {
  return (
    <Dialog open onClose={onClose} title="Color highlighted haplotypes">
      <DialogContent
        sx={{
          display: 'grid',
          gridTemplateColumns: 'auto 1fr 1fr',
          alignItems: 'center',
          gap: 1.5,
        }}
      >
        <Typography variant="subtitle2">Haplotype</Typography>
        <Typography variant="subtitle2">Color by</Typography>
        <Typography variant="subtitle2">Palette</Typography>
        {model.drawnWalks.map(walk => {
          const picks = picksOf(walk)
          const set = (color: Parameters<typeof model.setWalkColor>[1]) => {
            for (const name of picks) {
              model.setWalkColor(name, color)
            }
          }
          return (
            <Row
              key={picks.join()}
              label={picks.map(name => model.walkLabel(name)).join(', ')}
              field={laneFieldOf(walk.encoding.field)}
              scheme={walk.encoding.scheme}
              onField={field => {
                set({ field })
              }}
              onScheme={scheme => {
                set({ scheme })
              }}
            />
          )
        })}
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  )
})

const Row = observer(function Row({
  label,
  field,
  scheme,
  onField,
  onScheme,
}: {
  label: string
  field: WalkColorField
  scheme: WalkScheme
  onField: (field: WalkColorField) => void
  onScheme: (scheme: WalkScheme) => void
}) {
  return (
    <>
      <Typography variant="body2">{label}</Typography>
      <TextField
        select
        size="small"
        value={field}
        slotProps={{
          select: { SelectDisplayProps: { 'aria-label': `Color ${label} by` } },
        }}
        onChange={e => {
          const picked = FIELD_CHOICES.find(f => f.value === e.target.value)
          if (picked) {
            onField(picked.value)
          }
        }}
      >
        {FIELD_CHOICES.map(f => (
          <MenuItem key={f.value} value={f.value}>
            {f.label}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        size="small"
        value={scheme}
        slotProps={{
          select: {
            SelectDisplayProps: { 'aria-label': `Palette for ${label}` },
          },
        }}
        onChange={e => {
          const picked = SCHEME_CHOICES.find(s => s.value === e.target.value)
          if (picked) {
            onScheme(picked.value)
          }
        }}
      >
        {SCHEME_CHOICES.filter(
          s => s.value !== 'rainbow' || field === 'position',
        ).map(s => (
          <MenuItem key={s.value} value={s.value}>
            {s.label}
          </MenuItem>
        ))}
      </TextField>
    </>
  )
})

export default HighlightColorDialog
