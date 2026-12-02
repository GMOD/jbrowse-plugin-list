import loadMolstar from './loadMolstar'
import { serialPerPlugin } from './serialPerPlugin'
import { drawnUnder, structureRootCell } from './structureCells'
import { DRAWN_CHAINS_POLYMER } from './structurePipeline'

import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

export const SURFACE_TAG = 'jbrowse-surface'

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

export function storedSurface({
  encoding,
  ...rest
}: ProteinSurfaceInput): ProteinSurface {
  const opacity = encoding?.opacity
  return opacity === undefined
    ? rest
    : {
        ...rest,
        encoding: {
          opacity: typeof opacity === 'number' ? { value: opacity } : opacity,
        },
      }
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
    const current = existing.filter(
      c => (c.transform.params?.type?.params?.alpha as number) === alpha,
    )
    if (surface && current.length > 0 && current.length === existing.length) {
      continue
    }
    for (const c of existing) {
      update.delete(c.transform.ref)
      changed = true
    }
    if (!surface) {
      continue
    }
    const polymers = plugin.state.data.select(
      StateSelection.Generators.byRef(cell.transform.ref)
        .subtree()
        .withTransformer(StateTransforms.Model.StructureComponent)
        .filter(c => {
          const { type, label } = c.transform.params ?? {}
          return (
            (type?.name === 'static' && type.params === 'polymer') ||
            label === DRAWN_CHAINS_POLYMER
          )
        }),
    )
    for (const polymer of polymers) {
      const data = polymer.obj?.data as Structure | undefined
      if (data) {
        update.to(polymer).apply(
          StateTransforms.Representation.StructureRepresentation3D,
          createStructureRepresentationParams(plugin, data, {
            type: 'molecular-surface',
            typeParams: { alpha, quality: 'high' },
          }),
          drawnUnder(cell, SURFACE_TAG),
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
