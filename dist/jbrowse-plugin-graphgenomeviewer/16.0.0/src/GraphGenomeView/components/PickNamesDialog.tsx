import { Dialog } from '@jbrowse/core/ui'
import {
  Autocomplete,
  Button,
  Checkbox,
  DialogActions,
  DialogContent,
  TextField,
  Typography,
} from '@mui/material'
import { observer } from 'mobx-react'
import { useState } from 'react'

import type { ReactNode } from 'react'

// A set of names picked by search, in the order picked, committed on confirm
export default observer(function PickNamesDialog({
  title,
  label,
  caption,
  testId,
  options,
  initial,
  optionLabel = name => name,
  confirmLabel,
  onPick,
  onClose,
}: {
  title: string
  label: string
  caption: ReactNode
  testId: string
  options: string[]
  initial: readonly string[]
  optionLabel?: (name: string) => string
  confirmLabel: (picked: readonly string[]) => string
  onPick: (picked: string[]) => void
  onClose: () => void
}) {
  const [picked, setPicked] = useState<readonly string[]>(initial)
  // a name picked before and not among the choices here, such as a sample with
  // no walk in this cut, is offered too, so confirming does not drop it
  const [opened] = useState(initial)
  const offered = [...new Set([...options, ...opened])]
  return (
    <Dialog open onClose={onClose} title={title}>
      <DialogContent>
        <Autocomplete
          multiple
          disableCloseOnSelect
          data-testid={testId}
          options={offered}
          getOptionLabel={optionLabel}
          value={[...picked]}
          onChange={(_, value) => {
            setPicked(value)
          }}
          renderOption={({ key, ...props }, name, { selected }) => (
            <li key={key} {...props}>
              <Checkbox size="small" checked={selected} />
              {optionLabel(name)}
            </li>
          )}
          renderInput={params => (
            <TextField
              {...params}
              autoFocus
              label={label}
              placeholder="type to search"
            />
          )}
        />
        <Typography variant="caption" color="text.secondary">
          {caption}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => {
            onPick([...picked])
            onClose()
          }}
        >
          {confirmLabel(picked)}
        </Button>
      </DialogActions>
    </Dialog>
  )
})
