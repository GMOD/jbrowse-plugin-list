import loadMolstar from './loadMolstar'
import { serialPerPlugin } from './serialPerPlugin'
import { SURFACE_TAG, drawnUnder, structureRootCell } from './structureCells'
import { drawnKind } from './structurePipeline'

import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

/**
 * A molecular surface over each structure's polymer, drawn translucent over
 * the cartoon so a pocket, a groove or a filled cavity reads as shape. It
 * takes the view's color like the cartoon does. `show: false` draws none and
 * keeps the rest of its settings, as a host display's part does.
 */
export interface ProteinSurface {
  show?: boolean
  encoding?: { opacity?: { value: number } }
}

/** A surface as written, a bare number opacity included. */
export interface ProteinSurfaceInput {
  show?: boolean
  encoding?: { opacity?: { value: number } | number }
}

export const DEFAULT_SURFACE_OPACITY = 0.45

async function drawSurfaces({
  plugin,
  structures,
  surface,
}: {
  plugin: PluginContext
  structures: readonly Structure[]
  surface: ProteinSurface | undefined
}) {
  const molstar = await loadMolstar()
  const {
    PluginStateObject,
    StateSelection,
    StateTransforms,
    createStructureRepresentationParams,
  } = molstar
  const alpha = surface?.encoding?.opacity?.value ?? DEFAULT_SURFACE_OPACITY
  const update = plugin.state.data.build()
  let changed = false
  for (const structure of structures) {
    const cell = structureRootCell(plugin, molstar, structure)
    if (!cell) {
      continue
    }
    const existing = plugin.state.data.select(
      StateSelection.Generators.byRef(cell.transform.ref)
        .subtree()
        .withTag(SURFACE_TAG),
    )
    const alphas = existing
      .filter(
        c =>
          c.transform.transformer ===
          StateTransforms.Representation.StructureRepresentation3D,
      )
      .map(c => c.transform.params?.type.params.alpha)
    if (surface && alphas.length > 0 && alphas.every(a => a === alpha)) {
      continue
    }
    for (const c of existing) {
      update.delete(c.transform.ref)
      changed = true
    }
    if (!surface) {
      continue
    }
    const components = plugin.state.data.select(
      StateSelection.Generators.byRef(cell.transform.ref)
        .subtree()
        .withTransformer(StateTransforms.Model.StructureComponent),
    )
    for (const component of components) {
      const kind = drawnKind(component)
      const { obj } = component
      if (
        (kind === 'polymer' || kind === 'all') &&
        PluginStateObject.Molecule.Structure.is(obj)
      ) {
        const options = drawnUnder(cell, SURFACE_TAG)
        // a peptide's or a gappy chain's one component holds its ligands too
        const { ref } =
          kind === 'all'
            ? update.to(component).apply(
                StateTransforms.Model.StructureComponent,
                {
                  type: { name: 'static', params: 'polymer' },
                  nullIfEmpty: true,
                  label: 'Surface',
                },
                options,
              )
            : component.transform
        update.to(ref).apply(
          StateTransforms.Representation.StructureRepresentation3D,
          createStructureRepresentationParams(plugin, obj.data, {
            type: 'molecular-surface',
            typeParams: { alpha, quality: 'high' },
          }),
          options,
        )
        changed = true
      }
    }
  }
  if (changed) {
    await update.commit()
  }
  return changed
}

export function drawnSurface(surface: ProteinSurface | undefined) {
  return surface?.show === false ? undefined : surface
}

export function syncSurfaces(args: Parameters<typeof drawSurfaces>[0]) {
  return serialPerPlugin(args.plugin, () =>
    drawSurfaces({ ...args, surface: drawnSurface(args.surface) }),
  )
}
