import { NODE_COLOR_PRESETS } from '@jbrowse/bandage-core/grammar/presets'
import { observer } from 'mobx-react'

import LabelledSelect from './LabelledSelect'

import type { GraphPaneModel } from '../model'

const ColorSchemeSelect = observer(function ColorSchemeSelect({
  model,
}: {
  model: GraphPaneModel
}) {
  const fixed = model.colorSchemeLock
  const chosen = model.chosenNodeColor
  return (
    <LabelledSelect
      label="Color"
      size="small"
      sx={{ minWidth: 100 }}
      disabled={fixed !== undefined}
      title={fixed?.why}
      shown={fixed?.value ?? (chosen === undefined ? 'Custom' : undefined)}
      value={chosen ?? ''}
      options={NODE_COLOR_PRESETS.map(({ value }) => ({
        value,
        label: model.colorLabel(value),
      }))}
      testId="graph-color-select"
      onChange={value => {
        model.setNodeColor(value)
      }}
    />
  )
})

export default ColorSchemeSelect
