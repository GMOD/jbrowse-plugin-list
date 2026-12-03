import React from 'react'

import Typography from '@mui/material/Typography'
import { observer } from 'mobx-react'

export interface ColorKeyEntry {
  label: string
  color: string
}

const swatch = {
  width: 8,
  height: 8,
  border: '1px solid rgba(0,0,0,0.3)',
}

// 'inherit' for a key shown in a tooltip, whose text is light on dark
type KeyColor = 'textSecondary' | 'inherit'

const KeyRow = observer(function KeyRow({
  title,
  testId,
  color,
  children,
}: {
  title: string
  testId: string
  color: KeyColor
  children: React.ReactNode
}) {
  return (
    <Typography
      variant="caption"
      color={color}
      component="div"
      data-testid={testId}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 6,
        fontSize: 9,
        paddingLeft: 8,
      }}
    >
      <span>{title}:</span>
      {children}
    </Typography>
  )
})

const KeyEntry = observer(function KeyEntry({ label, color }: ColorKeyEntry) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <span style={{ ...swatch, background: color }} />
      {label}
    </span>
  )
})

export const ColorKey = observer(function ColorKey({
  title,
  entries,
  testId = 'track-legend',
  color = 'textSecondary',
}: {
  title: string
  entries: ColorKeyEntry[]
  testId?: string
  color?: KeyColor
}) {
  return (
    <KeyRow title={title} testId={testId} color={color}>
      {entries.map((entry, i) => (
        <KeyEntry key={`${i}-${entry.label}`} {...entry} />
      ))}
    </KeyRow>
  )
})

export const GradientKey = observer(function GradientKey({
  title,
  minLabel,
  maxLabel,
  colors,
  noValue,
  testId = 'track-legend',
  color = 'textSecondary',
}: {
  title: string
  minLabel: string
  maxLabel: string
  colors: string[]
  noValue?: ColorKeyEntry
  testId?: string
  color?: KeyColor
}) {
  return (
    <KeyRow title={title} testId={testId} color={color}>
      {minLabel}
      <span
        style={{
          ...swatch,
          width: 60,
          background: `linear-gradient(to right, ${colors.join(', ')})`,
        }}
      />
      {maxLabel}
      {noValue ? <KeyEntry {...noValue} /> : null}
    </KeyRow>
  )
})
