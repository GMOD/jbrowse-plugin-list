import {
  DEFAULT_VALUES_COLUMN,
  colorColumn,
  columnNamesOf,
  isMsaLookup,
  isSourceLookup,
  isTrackLookup,
} from './setting'

import type {
  ColorSetting,
  LookupAggregate,
  LookupOp,
  LookupStep,
} from './setting'

function withoutColumns(
  step: LookupStep,
  names: readonly (string | undefined)[],
): LookupStep[] {
  return isTrackLookup(step) || isSourceLookup(step)
    ? step.ops.some(op => !names.includes(op.as))
      ? [{ ...step, ops: step.ops.filter(op => !names.includes(op.as)) }]
      : []
    : isMsaLookup(step)
      ? step.ops.some(op => !names.includes(op.as))
        ? [{ ...step, ops: step.ops.filter(op => !names.includes(op.as)) }]
        : []
      : 'fields' in step
        ? step.fields.some(field => !names.includes(field))
          ? [
              {
                ...step,
                fields: step.fields.filter(field => !names.includes(field)),
              },
            ]
          : []
        : names.includes(step.as ?? DEFAULT_VALUES_COLUMN)
          ? []
          : [step]
}

function columnNameOf(op: LookupOp, field: string) {
  return op === 'count' ? 'count' : `${op}_${field.replaceAll('.', '_')}`
}

function unreadName(name: string, read: readonly string[]) {
  let candidate = name
  for (let i = 2; read.includes(candidate); i++) {
    candidate = `${name}_${i}`
  }
  return candidate
}

/**
 * The setting the genome-track dialog writes: a lookup of the track, its
 * reduction the color's field. It takes the place of the one column the
 * color read from a track or a named source unless a structure's filter or a
 * mark reads it (`filtered`), and leaves the view's other lookups and
 * columns, bar an unread one that gives the same column; a read one keeps its
 * name and the new column takes the next free `_2`, `_3`. The same track
 * keeps the filter written on it and the score field it read, unless the
 * dialog asked for one, and on the same scale the color's members, a
 * threshold its colors and names only while the cuts make as many intervals.
 */
export function trackColorSetting(
  setting: ColorSetting,
  {
    trackId,
    stat,
    scoreField,
    cuts,
    filtered = [],
  }: {
    trackId: string
    stat: LookupOp
    scoreField?: string
    cuts?: readonly number[]
    filtered?: readonly string[]
  },
): ColorSetting {
  const column = colorColumn(setting)
  const sameTrack =
    column?.kind === 'track' && column.step.from.trackId === trackId
      ? column
      : undefined
  const written = sameTrack ? setting.encoding.color : undefined
  const sameScale =
    (written?.scale?.type === 'threshold') === (cuts !== undefined)
      ? written
      : undefined
  const field =
    scoreField ??
    (sameTrack && stat !== 'count' ? sameTrack.aggregate.field : undefined)
  const replaced =
    column && column.kind !== 'values' && !filtered.includes(column.name)
      ? column.name
      : undefined
  const name = unreadName(
    columnNameOf(stat, field ?? 'score'),
    filtered.filter(read => columnNamesOf(setting.transform).includes(read)),
  )
  const aggregate: LookupAggregate =
    stat === 'count'
      ? { op: stat, as: name }
      : { op: stat, field: field ?? 'score', as: name }
  const sameBands =
    cuts !== undefined && sameScale?.scale?.range?.length === cuts.length + 1
  const filter = sameTrack?.step.from.filter
  return {
    encoding: {
      color: {
        ...sameScale,
        field: name,
        ...(cuts
          ? {
              scale: {
                ...sameScale?.scale,
                type: 'threshold',
                domain: cuts,
                range: sameBands ? sameScale.scale?.range : undefined,
                names: sameBands ? sameScale.scale?.names : undefined,
              },
            }
          : {}),
      },
    },
    transform: [
      ...setting.transform.flatMap(step =>
        withoutColumns(step, [replaced, name]),
      ),
      {
        type: 'lookup',
        from: filter ? { trackId, filter } : { trackId },
        ops: [aggregate],
      },
    ],
  }
}
