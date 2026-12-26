import { isAlive } from '@jbrowse/mobx-state-tree'

import { applyColorTheme } from './applyColorTheme'
import { drawnResidueIds } from './drawnResidueIds'
import loadMolstar from './loadMolstar'
import { drawInView } from './showLoading'
import { drawOnlyTableResidues } from './structurePipeline'
import { syncSurfaces } from './surface'

import type { FieldPresets } from '../vendor/jbrowse-color/colorScale'
import type { PaintedColor } from './applyColorTheme'
import type { ColorSetting } from './color/setting'
import type { ResidueIdsByEntity } from './drawnResidueIds'
import type { StructureFilter } from './residueFilter'
import type { ResidueTable } from './residueSelection'
import type { DrawingHost } from './showLoading'
import type { ProteinSurface } from './surface'
import type { ColumnValues } from './variantEffects'
import type { IAnyStateTreeNode } from '@jbrowse/mobx-state-tree'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

export type PaintedStructure = IAnyStateTreeNode & {
  readonly molstarStructures: readonly Structure[]
  readonly mappedEntity: { readonly entityId: string } | undefined
  readonly structureId: string
  readonly placedValues: ColumnValues<number | string> | undefined
  /** present where the B-factors are model confidence */
  readonly structureConfidence: unknown
  readonly filter: StructureFilter | undefined
  /** what its filter reads per residue, once known */
  readonly residueTable: ResidueTable | undefined
  setFilterResidueKeys: (
    keys: ReadonlyMap<Structure, ReadonlySet<number>>,
  ) => void
  setDrawnResidueIds: (ids: ResidueIdsByEntity) => void
}

export type ViewPainterHost = DrawingHost & {
  readonly molstarPluginContext: PluginContext | undefined
  readonly structures: readonly PaintedStructure[]
  readonly colorSetting: ColorSetting
  readonly colorPresets: FieldPresets
  readonly exonNumbers: readonly string[]
  readonly surface: ProteinSurface | undefined
  setPaintedColor: (color: PaintedColor | undefined) => void
}

/**
 * Builds the body of the autorun that paints the loaded structures: narrows
 * each to the residues its filter passes, builds or removes the surface, then
 * colors them all, the surface built first so it takes the color. Runs queue,
 * so two surface builds never overlap, and a run a later one is queued behind
 * does nothing, since the later one redraws all of it from newer state.
 */
export function makeViewPainter(host: ViewPainterHost) {
  let latest = 0
  let queue: Promise<unknown> = Promise.resolve()

  return function paintView() {
    const {
      molstarPluginContext: plugin,
      colorSetting: setting,
      colorPresets: presets,
      exonNumbers: exons,
      surface,
    } = host
    const structures = host.structures.flatMap(s =>
      s.molstarStructures.map(molstarStructure => ({
        molstarStructure,
        entityId: s.mappedEntity?.entityId,
        structureId: s.structureId,
        placedValues: s.placedValues,
        confidence: !!s.structureConfidence,
      })),
    )
    const narrowed = host.structures.flatMap(structure => {
      const { residueTable: table, molstarStructures, filter } = structure
      return table ? [{ structure, molstarStructures, filter, table }] : []
    })
    if (plugin && structures.length > 0) {
      const run = ++latest
      const earlier = queue
      queue = drawInView(host, plugin, async () => {
        await earlier
        if (run !== latest) {
          return
        }
        const keys = await drawOnlyTableResidues({
          plugin,
          structures: narrowed.flatMap(({ molstarStructures, filter, table }) =>
            molstarStructures.map(molstarStructure => ({
              molstarStructure,
              filter,
              table,
            })),
          ),
        })
        const molstar = await loadMolstar()
        for (const { structure, molstarStructures } of narrowed) {
          if (isAlive(structure)) {
            structure.setFilterResidueKeys(
              new Map(
                molstarStructures.flatMap(m => {
                  const passing = keys.get(m)
                  return passing ? [[m, passing] as const] : []
                }),
              ),
            )
            structure.setDrawnResidueIds(
              drawnResidueIds(plugin, molstar, molstarStructures),
            )
          }
        }
        await syncSurfaces({
          plugin,
          structures: structures.map(s => s.molstarStructure),
          surface,
        })
        if (run === latest) {
          const painted = await applyColorTheme({
            plugin,
            setting,
            presets,
            exons,
            structures,
          })
          if (run === latest && isAlive(host)) {
            host.setPaintedColor(painted)
          }
        }
      })
    }
  }
}
