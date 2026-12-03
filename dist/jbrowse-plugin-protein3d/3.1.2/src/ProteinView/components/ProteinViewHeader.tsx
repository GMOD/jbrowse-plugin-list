import React, { lazy, useState } from 'react'

import { LoadingEllipses } from '@jbrowse/core/ui'
import { getSession } from '@jbrowse/core/util'
import PaletteIcon from '@mui/icons-material/Palette'
import TuneIcon from '@mui/icons-material/Tune'
import Checkbox from '@mui/material/Checkbox'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import ListSubheader from '@mui/material/ListSubheader'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Tooltip from '@mui/material/Tooltip'
import { observer } from 'mobx-react'

import { PROTEIN_FIELDS, isProteinField } from '../color/presets'
import { colorColumn } from '../color/setting'
import { SOURCE_COLORS, isSourceColor } from '../color/sources'
import { ColorKey, GradientKey } from './ColorKey'
import HeaderStructureRows from './HeaderStructureRow'
import ProteinAlignment from './ProteinAlignment'
import ProteinAlignmentHelpButton from './ProteinAlignmentHelpButton'

import type { ProteinField } from '../color/presets'
import type { SourceColorField } from '../color/sources'
import type { JBrowsePluginProteinViewModel } from '../model'

const GenomeTrackColorDialog = lazy(() => import('./GenomeTrackColorDialog'))

const DEFAULT_COLOR_LABEL = 'Default (element/chain)'

const GENOME_TRACK_LABEL = 'Genome track'

type MenuField = ProteinField | SourceColorField

// a session's own values have no menu entry, since only a session can give
// them; a source's color is written by its field's name, which lifts to its
// lookup (liftColor)
const PROTEIN_CHOICES: MenuField[] =
  Object.keys(PROTEIN_FIELDS).filter(isProteinField)

const FIELD_CHOICES = PROTEIN_CHOICES.toSpliced(
  PROTEIN_CHOICES.indexOf('mappedChain') + 1,
  0,
  ...Object.keys(SOURCE_COLORS)
    .filter(isSourceColor)
    .filter(field => field !== 'alignmentSite'),
)

function fieldLabel(field: MenuField) {
  return isProteinField(field)
    ? PROTEIN_FIELDS[field]
    : SOURCE_COLORS[field].label
}

function colorLabelOf(model: JBrowsePluginProteinViewModel) {
  const field = model.encoding.color?.field
  const column = colorColumn(model.colorSetting)
  return column?.kind === 'track'
    ? GENOME_TRACK_LABEL
    : isProteinField(field) ||
        (isSourceColor(field) &&
          (column?.kind === 'source' || column?.kind === 'msa'))
      ? fieldLabel(field)
      : (field ?? DEFAULT_COLOR_LABEL)
}

// An icon rather than a select showing the field's name, which took the
// width of a structure's coverage line on every row beside it
const ColorMenu = observer(function ColorMenu({
  model,
}: {
  model: JBrowsePluginProteinViewModel
}) {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  const label = colorLabelOf(model)
  const title = `Color by: ${label}`
  const choose = (field?: MenuField) => {
    if (field !== model.encoding.color?.field) {
      model.chooseColor({
        encoding: field ? { color: { field } } : {},
        transform: model.stepsReadBesideColor,
      })
    }
    setAnchorEl(null)
  }
  return (
    <>
      <Tooltip title={title}>
        <IconButton
          size="small"
          aria-label={title}
          onClick={event => {
            setAnchorEl(event.currentTarget)
          }}
        >
          <PaletteIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => {
          setAnchorEl(null)
        }}
      >
        <MenuItem
          dense
          selected={label === DEFAULT_COLOR_LABEL}
          onClick={() => {
            choose()
          }}
        >
          {DEFAULT_COLOR_LABEL}
        </MenuItem>
        {FIELD_CHOICES.map(field => (
          <MenuItem
            key={field}
            dense
            selected={label === fieldLabel(field)}
            onClick={() => {
              choose(field)
            }}
          >
            {fieldLabel(field)}
          </MenuItem>
        ))}
        {model.alignmentSitesToggle ? (
          <MenuItem
            dense
            disabled={model.alignmentSitesToggle.disabled !== undefined}
            onClick={() => {
              model.toggleAlignmentSites()
              setAnchorEl(null)
            }}
          >
            <ListItemIcon>
              <Checkbox
                checked={model.alignmentSitesToggle.checked}
                size="small"
                edge="start"
                disableRipple
              />
            </ListItemIcon>
            <ListItemText secondary={model.alignmentSitesToggle.disabled}>
              Sites from the alignment as side chains
            </ListItemText>
          </MenuItem>
        ) : null}
        <MenuItem
          dense
          selected={label === GENOME_TRACK_LABEL}
          onClick={() => {
            getSession(model).queueDialog(handleClose => [
              GenomeTrackColorDialog,
              { model, handleClose },
            ])
            setAnchorEl(null)
          }}
        >
          {GENOME_TRACK_LABEL}...
        </MenuItem>
      </Menu>
    </>
  )
})

const ToggleMenuItem = observer(function ToggleMenuItem({
  checked,
  label,
  disabled,
  onToggle,
}: {
  checked: boolean
  label: string
  disabled?: boolean
  onToggle: () => void
}) {
  return (
    <MenuItem
      onClick={() => {
        onToggle()
      }}
      disabled={disabled}
      dense
    >
      <ListItemIcon>
        <Checkbox checked={checked} size="small" edge="start" disableRipple />
      </ListItemIcon>
      <ListItemText>{label}</ListItemText>
    </MenuItem>
  )
})

// Every toggle the view has, in one menu. The view menu carries actions, so a
// reader looking for a checkbox has one place to look rather than two lists
// that used to hold overlapping copies of the same four.
const DisplaySettingsMenu = observer(function DisplaySettingsMenu({
  model,
}: {
  model: JBrowsePluginProteinViewModel
}) {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  return (
    <>
      <Tooltip title="Display settings">
        <IconButton
          size="small"
          onClick={event => {
            setAnchorEl(event.currentTarget)
          }}
        >
          <TuneIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => {
          setAnchorEl(null)
        }}
      >
        {model.noPanelReason ? (
          <ListSubheader disableSticky sx={{ lineHeight: 2 }}>
            {model.noPanelReason}
          </ListSubheader>
        ) : null}
        {model.displayToggles.map(toggle => (
          <ToggleMenuItem
            key={toggle.key}
            checked={toggle.checked}
            label={toggle.label}
            disabled={toggle.disabled}
            onToggle={toggle.toggle}
          />
        ))}
        <Divider />
        {model.behaviorToggles.map(toggle => (
          <ToggleMenuItem
            key={toggle.label}
            checked={toggle.checked}
            label={toggle.label}
            onToggle={toggle.toggle}
          />
        ))}
      </Menu>
    </>
  )
})

const ProteinViewHeader = observer(function ProteinViewHeader({
  model,
}: {
  model: JBrowsePluginProteinViewModel
}) {
  const {
    alignmentStructure,
    showAlignment,
    colorKey,
    markKey,
    markColorKeys,
  } = model
  return (
    <div>
      {/* The view's controls share the first structure row's line rather than
          taking one of their own, which the hover readout used to fill only
          while something was hovered. */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <HeaderStructureRows model={model} />
        <div
          style={{
            display: 'flex',
            gap: 4,
            alignItems: 'center',
            flexShrink: 0,
            minHeight: 24,
          }}
        >
          <ColorMenu model={model} />
          <DisplaySettingsMenu model={model} />
          <ProteinAlignmentHelpButton model={model} />
        </div>
      </div>
      {colorKey?.kind === 'ramp' ? (
        <GradientKey {...colorKey} testId="structure-legend" />
      ) : colorKey ? (
        <ColorKey
          title={colorKey.title}
          entries={colorKey.entries}
          testId="structure-legend"
        />
      ) : null}
      {markKey.length > 0 ? (
        <ColorKey title="Marks" entries={markKey} testId="mark-legend" />
      ) : null}
      {markColorKeys.map(({ index, key }) =>
        key.kind === 'ramp' ? (
          <GradientKey key={index} {...key} testId="mark-color-legend" />
        ) : (
          <ColorKey
            key={index}
            title={key.title}
            entries={key.entries}
            testId="mark-color-legend"
          />
        ),
      )}
      {showAlignment && alignmentStructure?.panelAlignment ? (
        <ProteinAlignment model={alignmentStructure} />
      ) : showAlignment && alignmentStructure?.alignmentPending ? (
        <LoadingEllipses message="Loading pairwise alignment" />
      ) : null}
    </div>
  )
})

export default ProteinViewHeader
