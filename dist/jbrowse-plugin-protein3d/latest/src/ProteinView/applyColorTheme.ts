import { domainMarkOf } from './alignmentDomains'
import { constantPaint } from './color/paint'
import { resolvedColor } from './color/resolve'
import { proteinColorThemeOf } from './color/themeNames'
import loadMolstar from './loadMolstar'
import { serialPerPlugin } from './serialPerPlugin'
import { structureRepresentations, structureRootCell } from './structureCells'

import type { FieldPresets } from '../vendor/jbrowse-color/colorScale'
import type { FieldValues, ResolvedColor } from './color/resolve'
import type { ColorSetting } from './color/setting'
import type { ResidueIdsByEntity } from './drawnResidueIds'
import type { PlacedValues } from './variantEffects'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

export interface ColoredStructure {
  molstarStructure: Structure
  entityId?: string
  structureId?: string
  placedValues?: PlacedValues<number | string>
  placedSites?: PlacedValues
  /** whether its B-factors are model confidence */
  confidence?: boolean
}

function placedValues(structures: readonly ColoredStructure[]) {
  return structures.flatMap(s => [
    ...(s.placedValues?.byLabelSeqId.values() ?? []),
  ])
}

async function fieldValues(
  field: string | undefined,
  structures: readonly ColoredStructure[],
  exons: readonly string[],
): Promise<FieldValues> {
  const values = placedValues(structures)
  const numbers = values.filter(v => typeof v === 'number')
  return field === 'chain' ||
    field === 'residueName' ||
    field === 'bFactor' ||
    field === 'residue'
    ? (await loadMolstar()).structureFieldValues(
        field,
        structures.map(s => s.molstarStructure),
      )
    : field === 'exon'
      ? { observed: exons }
      : field === 'structure'
        ? {
            observed: [
              ...new Set(structures.flatMap(s => s.structureId ?? [])),
            ],
          }
        : { numbers, observed: [...new Set(values.map(String))] }
}

export type PaintedColor = ResolvedColor & {
  unvalued?: ReadonlySet<Structure>
}

export function proteinColorThemeParams(
  resolved: ResolvedColor,
  {
    revision,
    entityId = '',
    levels = [],
    representationType = '',
    placed = 'color',
    confidence = 'registry',
    structureId = '',
  }: {
    revision: number
    entityId?: string
    levels?: readonly string[]
    representationType?: string
    placed?: string
    confidence?: 'registry' | 'yes' | 'no'
    structureId?: string
  },
) {
  return {
    revision,
    entityId,
    levels,
    placed,
    confidence,
    structureId,
    mark: domainMarkOf(representationType),
    ...(resolved.kind === 'field'
      ? { field: resolved.field, paint: resolved.paint }
      : { field: '', paint: constantPaint(resolved.color) }),
  }
}

let revision = 0

// The representations come from the live state tree, not the hierarchy
// snapshot `updateRepresentationsTheme` reads (see structureRootCell).
async function recolor({
  plugin,
  setting,
  presets,
  levels,
  exons = [],
  structures,
}: {
  plugin: PluginContext
  setting: ColorSetting
  presets: FieldPresets
  /** the alignment domains' accessions, which placed indices name */
  levels?: readonly string[]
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
  const resolved = resolvedColor(
    setting,
    presets,
    await fieldValues(field, structures, exons),
  )
  revision++
  const update = plugin.state.data.build()
  let recolored = 0
  const unvalued = new Set<Structure>()
  for (const {
    molstarStructure,
    entityId,
    structureId,
    placedValues,
    placedSites,
    confidence = false,
  } of structures) {
    registerConfidence(molstarStructure, confidence)
    registerPlacedValues('color', molstarStructure, placedValues)
    registerStructureId(molstarStructure, structureId)
    if (field === 'alignmentDomain') {
      registerPlacedValues('alignment-sites', molstarStructure, placedSites)
    }
    const cell = structureRootCell(plugin, molstar, molstarStructure)
    const representations = cell
      ? structureRepresentations(plugin, molstar, cell)
      : []
    if (
      resolved?.kind === 'field' &&
      drawsNoValue(resolved.field, resolved.paint, [
        ...new Set(
          representations.flatMap(r => (r.obj ? [r.obj.data.sourceData] : [])),
        ),
      ])
    ) {
      unvalued.add(molstarStructure)
    }
    for (const representation of representations) {
      update.to(representation).update(prev => {
        prev.colorTheme = createStructureColorThemeParams(
          plugin,
          molstarStructure,
          prev.type.name,
          resolved ? proteinColorThemeOf(field ?? '') : undefined,
          resolved &&
            proteinColorThemeParams(resolved, {
              revision,
              entityId,
              levels,
              representationType: prev.type.name,
            }),
        )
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

function hasUnvaluedResidue({
  placedValues,
  drawn,
}: {
  placedValues?: PlacedValues<number | string>
  drawn: ResidueIdsByEntity
}) {
  return [...drawn].some(
    ([entityId, labelSeqIds]) =>
      placedValues?.entityId === entityId &&
      [...labelSeqIds].some(id => !placedValues.byLabelSeqId.has(id)),
  )
}

export function drawsUnvaluedResidue(
  structures: readonly Parameters<typeof hasUnvaluedResidue>[0][],
) {
  return structures.some(hasUnvaluedResidue)
}
