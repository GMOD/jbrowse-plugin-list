import React, { useEffect, useRef } from 'react'

import { ResizeHandle } from '@jbrowse/core/ui'
import { Tooltip } from '@mui/material'
import { autorun } from 'mobx'
import { observer } from 'mobx-react'
import {
  alignmentLength,
  structureAlignedSeq,
  transcriptAlignedSeq,
} from 'p2s_mapper'
import { makeStyles } from 'tss-react/mui'

import { followHover, offScreenCenterTarget } from '../autoScroll'
import { plddtBand } from '../color/presets'
import { LABEL_ELLIPSIS, LABEL_WIDTH, ROW_HEIGHT } from '../constants'
import useProteinFeatureTrackData from '../hooks/useProteinFeatureTrackData'
import { errorMessage } from '../util'
import AlignmentRuler from './AlignmentRuler'
import { ColorKey, GradientKey } from './ColorKey'
import ColumnOverlays, { SelectionBackdrop } from './ColumnOverlays'
import DomainRowTrack from './DomainRowTrack'
import FeatureTypeLabel from './FeatureTypeLabel'
import MismatchShading from './MismatchShading'
import ProteinFeatureTrack from './ProteinFeatureTrack'
import ResidueValueTrack from './ResidueValueTrack'
import SplitString from './SplitString'

import type { ColorKey as ColorKeyOf } from '../color/resolve'
import type { JBrowsePluginProteinStructureModel } from '../model'

const RowKey = observer(function RowKey({
  colorKey,
  testId,
}: {
  colorKey: ColorKeyOf
  testId?: string
}) {
  return colorKey.kind === 'ramp' ? (
    <GradientKey {...colorKey} testId={testId} color="inherit" />
  ) : (
    <ColorKey
      title={colorKey.title}
      entries={colorKey.entries}
      testId={testId}
      color="inherit"
    />
  )
})

// The alignment is drawn on its own panel rather than the page background, so
// it needs the theme's paper color explicitly — hardcoding white left the
// residue letters (theme text color) invisible under the dark theme.
const useStyles = makeStyles()(theme => ({
  scroll: {
    overflow: 'auto',
    whiteSpace: 'nowrap',
    flex: 1,
    paddingBottom: 2,
    backgroundColor: theme.palette.background.paper,
  },
  trackMessage: {
    position: 'sticky',
    left: 0,
    lineHeight: `${ROW_HEIGHT}px`,
    color: theme.palette.text.secondary,
  },
  trackError: {
    color: theme.palette.error.main,
  },
}))

/**
 * One row of the panel. The label column and the scrolling tracks both draw
 * every row at its `height`, so a label cannot drift from its track: they used
 * to be two lists kept the same height by hand, and a "Loading..." cell that
 * only the label column drew pushed every label below it off its track.
 */
interface TrackRow {
  key: string
  height: number
  label: React.ReactNode
  content: React.ReactNode
  // a click selects the residue under the pointer; the tracks only hover, so
  // a click that misses a feature bar leaves the selection alone
  selectsResidue?: boolean
}

const GutterLabel = observer(function GutterLabel({
  label,
  title,
}: {
  label: string
  title: React.ReactNode
}) {
  return (
    <Tooltip title={title} placement="left">
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
        }}
      >
        <span style={LABEL_ELLIPSIS}>{label}</span>
      </div>
    </Tooltip>
  )
})

// Every residue is a DOM span, unwindowed. Measured 2026-11-25 on a real GPU,
// RyR1's 5,037 residues hover at one frame per column with no long task and
// mount once in about 0.3 s, so canvas rows were not worth it; windowing the
// columns or one shared feature tooltip would come first.
const ProteinAlignment = observer(function ProteinAlignment({
  model,
}: {
  model: JBrowsePluginProteinStructureModel
}) {
  const {
    alignment,
    panelAlignment,
    showProteinTracks,
    showAllFeatureTracks,
    label,
    confidenceCells,
    columnWidth,
    laneHeight,
    domainRows,
  } = model
  const hydrophobicityCells = showAllFeatureTracks
    ? model.hydrophobicityCells
    : []
  const { classes, cx } = useStyles()
  const containerRef = useRef<HTMLDivElement>(null)
  const lastScrolledSelectionRef = useRef<string | undefined>(undefined)
  const {
    uniprotId,
    mapUniProtPosition,
    isLoading: uniprotLoading,
    error: uniprotError,
    isoformAccession,
  } = model.uniProtEntry
  const {
    groups,
    isLoading: trackLoading,
    error: trackError,
  } = useProteinFeatureTrackData(
    model,
    isoformAccession ? undefined : uniprotId,
    mapUniProtPosition,
  )
  const featureLoading = uniprotLoading || trackLoading
  // Two different failures reach one row, and "Error" alone leaves the reader
  // guessing whether the structure has no UniProt entry or the entry's
  // features would not download.
  const featureError = uniprotError ?? trackError
  const featureErrorMessage = featureError
    ? `${
        uniprotError
          ? `Could not map ${label} to a UniProt entry through SIFTS`
          : `Could not load UniProt features for ${uniprotId ?? label}`
      }: ${errorMessage(featureError)}`
    : undefined

  useEffect(() => followHover(model, () => containerRef.current), [model])

  // a fitted alignment shares the scrolling area's width among its columns
  const { fitsPanel } = model
  useEffect(() => {
    const container = containerRef.current
    if (!container || !fitsPanel) {
      return
    }
    const observer = new ResizeObserver(() => {
      model.setPanelWidth(container.clientWidth)
    })
    observer.observe(container)
    model.setPanelWidth(container.clientWidth)
    return () => {
      observer.disconnect()
    }
  }, [model, panelAlignment, fitsPanel])

  // Scroll a selection into view when it changes to an off-screen one — both
  // a declared seed on open and a later click on a distant feature bar, which
  // would otherwise select something the user can't see. Several ranges scroll
  // to their first. Keyed on the ranges so it fires once per distinct
  // selection and doesn't fight the user's own scrolling afterward.
  useEffect(
    () =>
      autorun(() => {
        const container = containerRef.current
        const ranges = model.clickAlignmentRanges
        const range = ranges[0]
        if (container) {
          if (range) {
            const key = ranges.map(r => `${r.start}-${r.end}`).join(',')
            if (key !== lastScrolledSelectionRef.current) {
              lastScrolledSelectionRef.current = key
              const target = offScreenCenterTarget({
                start: range.start * model.columnWidth,
                end: (range.end + 1) * model.columnWidth,
                scrollLeft: container.scrollLeft,
                clientWidth: container.clientWidth,
              })
              if (target !== undefined) {
                container.scrollLeft = target
              }
            }
          } else {
            lastScrolledSelectionRef.current = undefined
          }
        }
      }),
    [model],
  )

  if (!panelAlignment) {
    return null
  }

  const columns = alignmentLength(panelAlignment)
  const sequenceRow = (
    key: string,
    rowLabel: string,
    title: string,
    str: string,
    shading?: React.ReactNode,
  ): TrackRow => ({
    key,
    height: ROW_HEIGHT,
    label: <GutterLabel label={rowLabel} title={title} />,
    content: (
      <div style={{ lineHeight: `${ROW_HEIGHT}px` }}>
        {shading}
        {model.lettersFit ? <SplitString model={model} str={str} /> : null}
      </div>
    ),
    selectsResidue: true,
  })
  const featuresPending =
    !featureErrorMessage && !isoformAccession && featureLoading
  const featureStatus =
    featureErrorMessage ??
    (isoformAccession
      ? `UniProt features are numbered for ${uniprotId}; this model is isoform ${isoformAccession}`
      : featuresPending
        ? 'Loading UniProt features...'
        : '')

  // Two rows rather than the pairwise `|`/`:` consensus between them: whether
  // the residues agree is shaded onto the structure's own letters, so it costs
  // no height and a mismatch stands out instead of being a missing bar.
  const sequenceRows = [
    ...(alignment
      ? [
          sequenceRow(
            'transcript',
            'GENOME',
            "The protein as the reference genome's transcript translates",
            transcriptAlignedSeq(alignment),
          ),
        ]
      : []),
    sequenceRow(
      'structure',
      'STRUCT',
      alignment
        ? "The protein as the structure file spells it. Shaded where it differs from the transcript's: amber for a similar amino acid, red for a different one."
        : 'The protein as the structure file spells it',
      structureAlignedSeq(panelAlignment),
      <MismatchShading model={model} />,
    ),
  ]
  const rows: TrackRow[] = [
    ...sequenceRows,
    {
      key: 'ruler',
      height: ROW_HEIGHT,
      label: (
        <GutterLabel
          label="residue"
          title="Residue numbers as the structure's authors assigned them, the numbering papers and the 3D view's hover label use"
        />
      ),
      content: <AlignmentRuler model={model} columns={columns} />,
      selectsResidue: true,
    },
  ]
  const sequenceHeight = sequenceRows.length * ROW_HEIGHT
  let trackLanes = 0
  const trackRow = (
    key: string,
    lanes: number,
    rowLabel: React.ReactNode,
    content: React.ReactNode,
  ) => {
    trackLanes += lanes
    rows.push({ key, height: lanes * laneHeight, label: rowLabel, content })
  }
  const sectionTitle = (key: string, title: string) => {
    rows.push({
      key,
      height: ROW_HEIGHT,
      label: null,
      content: <span className={classes.trackMessage}>{title}</span>,
    })
  }
  if (showProteinTracks) {
    if (domainRows.length > 0) {
      sectionTitle('alignment-section', 'From the alignment')
      for (const row of domainRows) {
        trackRow(
          `alignment-${row.accession}`,
          1,
          <GutterLabel
            label={row.label}
            title={`${row.label} (${row.accession}), a ${row.kind} the connected alignment draws on its query row`}
          />,
          <DomainRowTrack row={row} model={model} />,
        )
      }
      sectionTitle('uniprot-section', 'From UniProt')
    }
    if (featureStatus) {
      rows.push({
        key: 'uniprot-status',
        height: ROW_HEIGHT,
        label: <GutterLabel label="UniProt" title={featureStatus} />,
        content: (
          <span
            data-busy={featuresPending || undefined}
            className={cx(
              classes.trackMessage,
              featureErrorMessage && classes.trackError,
            )}
          >
            {featureStatus}
          </span>
        ),
      })
    }
    for (const group of groups ?? []) {
      trackRow(
        `feature-${group.type}`,
        model.expandedFeatureTypes.has(group.type) ? group.laneCount : 1,
        <FeatureTypeLabel
          type={group.type}
          laneCount={group.laneCount}
          model={model}
        />,
        <ProteinFeatureTrack group={group} model={model} />,
      )
    }
    const { plddtScale, hydrophobicityScale } = model
    if (confidenceCells.length > 0 && plddtScale) {
      trackRow(
        'plddt',
        1,
        <GutterLabel
          label="pLDDT"
          title={<RowKey colorKey={plddtScale.key} />}
        />,
        <ResidueValueTrack
          cells={confidenceCells}
          colorFor={plddtScale.paint}
          formatValue={v => `pLDDT ${v.toFixed(0)} · ${plddtBand(v)}`}
          model={model}
        />,
      )
    }
    if (hydrophobicityCells.length > 0 && hydrophobicityScale) {
      trackRow(
        'hydrophobicity',
        1,
        <GutterLabel
          label="hydro"
          title={
            <RowKey
              colorKey={hydrophobicityScale.key}
              testId="hydrophobicity-legend"
            />
          }
        />,
        <ResidueValueTrack
          cells={hydrophobicityCells}
          colorFor={hydrophobicityScale.paint}
          formatValue={v => `Kyte-Doolittle ${v.toFixed(1)}`}
          model={model}
        />,
      )
    }
  }

  const columnAt = (event: React.MouseEvent<HTMLDivElement>) => {
    const { left } = event.currentTarget.getBoundingClientRect()
    const col = Math.floor((event.clientX - left) / columnWidth)
    return col >= 0 && col < columns ? col : undefined
  }

  return (
    // The structure's name, quality, chain and UniProt entry are on its header
    // row, which marks this panel as the open one, so the panel has no title.
    <div data-testid="protein-alignment-panel" data-structure={label}>
      <div
        style={{
          display: 'flex',
          fontSize: 9,
          fontFamily: 'monospace',
          margin: '2px 8px 4px',
        }}
        onMouseEnter={() => {
          model.setIsMouseInAlignment(true)
        }}
        onMouseLeave={() => {
          model.leaveAlignment()
        }}
      >
        <div
          style={{
            flexShrink: 0,
            width: LABEL_WIDTH,
            paddingRight: 4,
            whiteSpace: 'nowrap',
            lineHeight: 1,
          }}
        >
          {rows.map(row => (
            <div
              key={row.key}
              data-row-label={row.key}
              style={{ height: row.height, overflow: 'hidden' }}
            >
              {row.label}
            </div>
          ))}
        </div>
        <div ref={containerRef} className={classes.scroll}>
          {/* One hover handler for every row: a column is a column whichever
              row the pointer is on. */}
          <div
            data-testid="alignment-rows"
            style={{ position: 'relative', width: columns * columnWidth }}
            onMouseMove={event => {
              const col = columnAt(event)
              if (col === undefined) {
                model.setHoveredPosition(undefined)
              } else {
                model.hoverAlignmentPosition(col)
              }
            }}
            onMouseLeave={() => {
              model.setHoveredPosition(undefined)
            }}
          >
            <SelectionBackdrop model={model} matchHeight={sequenceHeight} />
            {rows.map(row => (
              <div
                key={row.key}
                data-row={row.key}
                style={{
                  position: 'relative',
                  height: row.height,
                  cursor: row.selectsResidue ? 'pointer' : undefined,
                }}
                onClick={
                  row.selectsResidue
                    ? event => {
                        const col = columnAt(event)
                        if (col !== undefined) {
                          model.clickAlignmentPosition(col)
                        }
                      }
                    : undefined
                }
              >
                {row.content}
              </div>
            ))}
            <ColumnOverlays model={model} />
          </div>
        </div>
      </div>
      {trackLanes > 0 ? (
        <ResizeHandle
          bar
          title="Drag to resize the feature tracks"
          data-testid="feature-tracks-resize-handle"
          gain={trackLanes}
          onDrag={distance => {
            model.resizeTracks(distance)
          }}
        />
      ) : null}
    </div>
  )
})

export default ProteinAlignment
