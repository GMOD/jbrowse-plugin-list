import { isRecord } from '../LaunchProteinView/utils/isRecord'
import { constantPaint } from './color/paint'
import { resolvedColor } from './color/resolve'
import { proteinColorThemeOf } from './color/themeNames'
import loadMolstar from './loadMolstar'
import { serialPerPlugin } from './serialPerPlugin'
import { structureRepresentations, structureRootCell } from './structureCells'
import { valuesOf } from './variantEffects'

import type { FieldPresets } from '../vendor/jbrowse-color/colorScale'
import type { FieldValues, ResolvedColor } from './color/resolve'
import type { ColorSetting } from './color/setting'
import type { ResidueIdsByEntity } from './drawnResidueIds'
import type { ColumnValues } from './variantEffects'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

export interface ColoredStructure {
  molstarStructure: Structure
  entityId?: string
  structureId?: string
  placedValues?: ColumnValues<number | string>
  /** whether its B-factors are model confidence */
  confidence?: boolean
}

function placedValues(structures: readonly ColoredStructure[]) {
  return structures.flatMap(s =>
    s.placedValues ? valuesOf(s.placedValues) : [],
  )
}

async function fieldValues(
  field: string | undefined,
  structures: readonly ColoredStructure[],
  drawn: readonly Structure[],
  exons: readonly string[],
): Promise<FieldValues> {
  const values = placedValues(structures)
  return field === 'plddt' ||
    field === 'chain' ||
    field === 'residueName' ||
    field === 'residueCitation' ||
    field === 'bFactor' ||
    field === 'hydrophobicity' ||
    field === 'residue'
    ? (await loadMolstar()).structureFieldValues(field, drawn)
    : field === 'exon'
      ? { observed: exons }
      : field === 'structure'
        ? {
            observed: [
              ...new Set(structures.flatMap(s => s.structureId ?? [])),
            ],
          }
        : {
            numbers: values.filter(v => typeof v === 'number'),
            observed: [...new Set(values.filter(v => typeof v === 'string'))],
          }
}

export type PaintedColor = ResolvedColor & {
  unvalued?: ReadonlySet<Structure>
}

export function proteinColorThemeParams(
  resolved: ResolvedColor,
  {
    revision,
    entityId = '',
    placed = 'color',
    confidence = 'registry',
    structureId = '',
  }: {
    revision: number
    entityId?: string
    placed?: string
    confidence?: 'registry' | 'yes' | 'no'
    structureId?: string
  },
) {
  return {
    revision,
    entityId,
    placed,
    confidence,
    structureId,
    ...(resolved.kind === 'field'
      ? { field: resolved.field, paint: resolved.paint }
      : { field: '', paint: constantPaint(resolved.color) }),
  }
}

/**
 * Deals Mol*'s own chain colors in the view's order, and says where each
 * structure's start. They run on from one structure to the next by an offset
 * Mol* gives each model as its file lands, so of files downloaded side by side
 * the first to land took the first colors. The offset itself is dealt, since
 * the sticks Mol* draws around a focused residue read it too.
 */
function dealChainOffsets(
  structures: readonly ColoredStructure[],
  { Model }: Awaited<ReturnType<typeof loadMolstar>>,
) {
  let next = { auth: 0, label: 0 }
  return new Map(
    structures.map(({ molstarStructure }) => {
      const start = next.label
      for (const model of molstarStructure.models) {
        const { auth, label } = Model.AsymIdCount.get(model)
        Model.AsymIdOffset.set(model, { value: next }, next)
        next = { auth: next.auth + auth, label: next.label + label }
      }
      return [molstarStructure, start] as const
    }),
  )
}

/**
 * Theme params that change with `offset` and paint the same. Mol* repaints a
 * theme only when a param it declares changes, which a model's offset is not;
 * the position beside each color of a `set` list is one, and only an
 * `interpolate` list reads it. A ligand's carbons nest the chain colors.
 */
function markedWithOffset(params: unknown, offset: number): unknown {
  if (!isRecord(params)) {
    return params
  }
  const { palette, carbonColor } = params
  const list =
    isRecord(palette) && isRecord(palette.params)
      ? palette.params.list
      : undefined
  return isRecord(palette) &&
    isRecord(list) &&
    list.kind === 'set' &&
    Array.isArray(list.colors)
    ? {
        ...params,
        palette: {
          ...palette,
          params: {
            list: {
              ...list,
              colors: list.colors.map((color: unknown) => [color, offset]),
            },
          },
        },
      }
    : isRecord(carbonColor)
      ? {
          ...params,
          carbonColor: {
            ...carbonColor,
            params: markedWithOffset(carbonColor.params, offset),
          },
        }
      : params
}

let revision = 0

// The representations come from the live state tree, not the hierarchy
// snapshot `updateRepresentationsTheme` reads (see structureRootCell).
async function recolor({
  plugin,
  setting,
  presets,
  exons = [],
  structures,
}: {
  plugin: PluginContext
  setting: ColorSetting
  presets: FieldPresets
  /** the transcript's exon numbers, dealt in order */
  exons?: readonly string[]
  structures: readonly ColoredStructure[]
}) {
  const molstar = await loadMolstar()
  const {
    createStructureColorThemeParams,
    drawsNoValue,
    registerConfidence,
    registerPlacedValues,
    registerStructureId,
  } = molstar
  const field = setting.encoding.color?.field
  const painted = structures.map(structure => {
    const { molstarStructure, structureId, placedValues, confidence } =
      structure
    registerConfidence(molstarStructure, !!confidence)
    registerPlacedValues('color', molstarStructure, placedValues)
    registerStructureId(molstarStructure, structureId)
    const cell = structureRootCell(plugin, molstar, molstarStructure)
    const representations = cell
      ? structureRepresentations(plugin, molstar, cell)
      : []
    const drawn = [
      ...new Set(
        representations.flatMap(r => (r.obj ? [r.obj.data.sourceData] : [])),
      ),
    ]
    return { ...structure, representations, drawn }
  })
  const drawn = painted.flatMap(p => p.drawn).filter(s => s.elementCount > 0)
  const resolved = resolvedColor(
    setting,
    presets,
    await fieldValues(
      field,
      structures,
      // a filter that draws nothing leaves the scale its whole structure's
      drawn.length > 0 ? drawn : structures.map(s => s.molstarStructure),
      exons,
    ),
  )
  revision++
  const offsets = resolved ? undefined : dealChainOffsets(structures, molstar)
  const update = plugin.state.data.build()
  let recolored = 0
  const unvalued = new Set<Structure>()
  for (const {
    molstarStructure,
    entityId,
    placedValues,
    representations,
    drawn,
  } of painted) {
    if (
      resolved?.kind === 'field' &&
      drawsNoValue(resolved.field, resolved.paint, drawn, placedValues)
    ) {
      unvalued.add(molstarStructure)
    }
    for (const representation of representations) {
      update.to(representation).update(prev => {
        const theme = createStructureColorThemeParams(
          plugin,
          molstarStructure,
          prev.type.name,
          resolved ? proteinColorThemeOf(field ?? '') : undefined,
          resolved && proteinColorThemeParams(resolved, { revision, entityId }),
        )
        const offset = offsets?.get(molstarStructure)
        prev.colorTheme =
          offset === undefined
            ? theme
            : { ...theme, params: markedWithOffset(theme.params, offset) }
      })
      recolored++
    }
  }
  if (recolored > 0) {
    await update.commit()
  }
  return resolved && { ...resolved, unvalued }
}

export function applyColorTheme(args: Parameters<typeof recolor>[0]) {
  return serialPerPlugin(args.plugin, () => recolor(args))
}

// values keyed by site are read off the drawn structures instead, by
// drawsNoValue, since a site is a chain's and `drawn` lists an entity's residues
function hasUnvaluedResidue({
  placedValues,
  drawn,
}: {
  placedValues?: ColumnValues<number | string>
  drawn: ResidueIdsByEntity
}) {
  return [...drawn].some(
    ([entityId, labelSeqIds]) =>
      placedValues !== undefined &&
      'entityId' in placedValues &&
      placedValues.entityId === entityId &&
      [...labelSeqIds].some(id => !placedValues.byLabelSeqId.has(id)),
  )
}

export function drawsUnvaluedResidue(
  structures: readonly Parameters<typeof hasUnvaluedResidue>[0][],
) {
  return structures.some(hasUnvaluedResidue)
}
