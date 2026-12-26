import { residueLoci } from './applyLociInteractivity'
import loadMolstar from './loadMolstar'
import { structuresSuperposed } from './structureSuperposer'

import type { KeyedStructure, SuperpositionState } from './structureSuperposer'
import type { Loci } from 'molstar/lib/mol-model/loci'
import type { Structure } from 'molstar/lib/mol-model/structure'

interface SettlingStructure extends KeyedStructure {
  readonly loading: boolean
}

interface FramedStructure extends SettlingStructure {
  readonly seedLit: boolean
  readonly show: boolean
  readonly molstarStructure: Structure | undefined
  readonly mappedEntity: { entityId: string } | undefined
  readonly clickedLabelSeqIds: number[]
}

export interface FramingPlugin {
  managers: {
    camera: { focusLoci(loci: Loci[]): void }
    structure: { focus: { setFromLoci(loci: Loci): void } }
  }
}

export interface SelectionFramerHost extends SuperpositionState {
  readonly molstarPluginContext: FramingPlugin | undefined
  /** the view's fixed camera, which no seed moves */
  readonly camera?: unknown
  readonly structures: readonly FramedStructure[]
}

/**
 * Every structure loaded and aligned or failed and, with several loaded,
 * superposed as they are now: the reset that ends a superposition would undo
 * any framing done before it. The superposer keys only what reached Mol*, so a
 * failed structure is left out of the comparison.
 */
export function structuresSettled(
  host: SuperpositionState & {
    readonly structures: readonly SettlingStructure[]
  },
) {
  const { structures } = host
  return (
    structures.length > 0 &&
    structures.every(s => !s.loading) &&
    structuresSuperposed(host)
  )
}

interface FrameTarget {
  structure: Structure
  entityId: string | undefined
  labelSeqIds: number[]
}

/**
 * Moves the camera to the residues, unless `moveCamera` is false. A single
 * residue is also focused, which draws it, its neighbours and their contacts
 * as sticks, as clicking it in 3D does; Mol* focuses one structure at a time,
 * so that is the first target's. `stillCurrent` is asked after Mol* loads, so
 * a plugin replaced meanwhile is left alone.
 */
export async function frameResidues(
  plugin: FramingPlugin,
  targets: FrameTarget[],
  stillCurrent = () => true,
  moveCamera = true,
) {
  const molstar = await loadMolstar()
  if (stillCurrent()) {
    const loci = targets.map(t => residueLoci(molstar, t))
    if (moveCamera) {
      plugin.managers.camera.focusLoci(loci)
    }
    if (loci[0] && targets[0]?.labelSeqIds.length === 1) {
      plugin.managers.structure.focus.setFromLoci(loci[0])
    }
  }
}

/**
 * Builds the body of the autorun that moves the camera to a declared
 * selection. A session "opened on R248" used to show the whole fold with R248
 * out of sight. It waits until every structure has settled and, with several,
 * until they are superposed, because the reset that ends a superposition would
 * undo it; then it frames the seeded residues once per plugin. Only a spec's
 * seed or focusResidues moves the camera: a click is the user's, and the view
 * they chose stays. Beside a fixed camera a seed moves nothing.
 */
export function makeSelectionFramer(host: SelectionFramerHost) {
  let framedPlugin: SelectionFramerHost['molstarPluginContext']

  return function frameSeededSelection() {
    const { molstarPluginContext: plugin, structures } = host
    if (!plugin || plugin === framedPlugin || !structuresSettled(host)) {
      return
    }
    // a seed resolved by the same change that settles the structure may land
    // after this run, so the plugin counts as framed only once it has targets
    const targets = structures.flatMap(s =>
      s.seedLit && s.show && s.molstarStructure && s.clickedLabelSeqIds.length
        ? [
            {
              structure: s.molstarStructure,
              entityId: s.mappedEntity?.entityId,
              labelSeqIds: s.clickedLabelSeqIds,
            },
          ]
        : [],
    )
    if (targets.length === 0) {
      return
    }
    framedPlugin = plugin
    frameResidues(
      plugin,
      targets,
      () => host.molstarPluginContext === plugin,
      !host.camera,
    ).catch((e: unknown) => {
      console.error(e)
    })
  }
}
