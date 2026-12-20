import { colorColumn, columnNamesOf, keptBesideColor } from './setting'

import type { ColorSetting, LookupAggregate, LookupOp } from './setting'

function columnNameOf(op: LookupOp, field: string) {
  return op === 'count' ? 'count' : `${op}_${field.replaceAll('.', '_')}`
}

function unreadName(name: string, taken: readonly string[]) {
  let candidate = name
  for (let i = 2; taken.includes(candidate); i++) {
    candidate = `${name}_${i}`
  }
  return candidate
}

/**
 * The setting the genome-track dialog writes: a lookup of the track, its
 * reduction the color's field, beside the steps any newly picked color keeps
 * (keptBesideColor, over the fields `read` names). A kept column keeps its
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
    read = [],
  }: {
    trackId: string
    stat: LookupOp
    scoreField?: string
    cuts?: readonly number[]
    read?: readonly unknown[]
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
  const kept = keptBesideColor(setting.transform, read)
  const name = unreadName(
    columnNameOf(stat, field ?? 'score'),
    columnNamesOf(kept),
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
      ...kept,
      {
        type: 'lookup',
        from: filter ? { trackId, filter } : { trackId },
        ops: [aggregate],
      },
    ],
  }
}
