import { isAlive } from '@jbrowse/mobx-state-tree'

import loadMolstar from './loadMolstar'
import { reportPluginFailure } from './reportPluginFailure'
import { applySavedCamera } from './savedCamera'
import {
  highlightCameraSnapshot,
  syncSessionHighlightMarks,
} from './sessionHighlights'
import { drawInView } from './showLoading'

import type { FailureHost } from './reportPluginFailure'
import type { StructureFilter } from './residueFilter'
import type { SavedCamera } from './savedCamera'
import type { ResidueMark } from './sessionHighlights'
import type { DrawingHost } from './showLoading'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

interface CameraHost {
  readonly molstarPluginContext: PluginContext | undefined
  /** the view's fixed camera, which highlights do not turn */
  readonly camera: SavedCamera | undefined
}

export type HighlightDrawerHost = DrawingHost &
  CameraHost & {
    readonly structures: readonly {
      readonly molstarStructures: readonly Structure[]
      readonly sessionHighlightMarks: readonly ResidueMark[]
      readonly filter: StructureFilter | undefined
      readonly filterResidueKeys: ReadonlyMap<Structure, ReadonlySet<number>>
      readonly seededSelection: boolean
    }[]
  }

/** Turns the camera to the labelled residues' side, and says whether any
 * residue is labelled. */
function faceHighlights(
  plugin: PluginContext,
  molstar: Awaited<ReturnType<typeof loadMolstar>>,
) {
  const snapshot = highlightCameraSnapshot(plugin, molstar)
  if (snapshot) {
    plugin.canvas3d?.requestCameraReset({
      snapshot: (_, camera) => snapshot(camera),
    })
  }
  return snapshot !== undefined
}

/**
 * Builds the body of the autorun that draws the session's highlights on the
 * residues each genome region codes for. A plugin's first labelled sync turns
 * the camera toward them, unless the view fixes one or a seeded selection
 * frames its own residues.
 */
export function makeHighlightDrawer(host: HighlightDrawerHost) {
  let turned: PluginContext | undefined

  return function drawSessionHighlights() {
    const { molstarPluginContext: plugin } = host
    const structures = host.structures.flatMap(s =>
      s.molstarStructures.map((molstarStructure, model) => ({
        molstarStructure,
        marks: s.sessionHighlightMarks,
        labels: model === 0,
        filter: s.filter,
        residueKeys: s.filterResidueKeys.get(molstarStructure),
      })),
    )
    const seeded = host.structures.some(s => s.seededSelection)
    if (plugin && structures.length > 0) {
      void drawInView(host, plugin, async () => {
        await syncSessionHighlightMarks({ plugin, structures })
        const molstar = await loadMolstar()
        if (
          turned !== plugin &&
          !seeded &&
          isAlive(host) &&
          !host.camera &&
          faceHighlights(plugin, molstar)
        ) {
          turned = plugin
        }
      })
    }
  }
}

/**
 * Builds the body of the autorun that makes Reset Zoom return to the view's
 * fixed camera, or frame the scene from the labelled residues' side, and the
 * disposer that stops it. Mol*'s own handler runs first and requests a plain
 * reset, which this request then overrides.
 */
export function makeResetTurner(host: FailureHost & CameraHost) {
  let stop = () => {}

  function turnResets() {
    stop()
    const { molstarPluginContext: plugin } = host
    let unsubscribe = () => {}
    let stopped = false
    stop = () => {
      stopped = true
      unsubscribe()
    }
    if (plugin) {
      loadMolstar()
        .then(molstar => {
          if (!stopped) {
            const subscription = molstar.PluginCommands.Camera.Reset.subscribe(
              plugin,
              ({ snapshot }) => {
                if (!snapshot && host.camera) {
                  applySavedCamera(plugin.canvas3d, molstar, host.camera)
                } else if (!snapshot) {
                  faceHighlights(plugin, molstar)
                }
              },
            )
            unsubscribe = () => {
              subscription.unsubscribe()
            }
          }
        })
        .catch(reportPluginFailure(host, plugin))
    }
  }

  return {
    turnResets,
    dispose: () => {
      stop()
    },
  }
}
