import { BaseViewModel } from '@jbrowse/core/pluggableElementTypes/models'
import { getSession, isViewContainer } from '@jbrowse/core/util'
import { isAlive, types } from '@jbrowse/mobx-state-tree'

import { ggvSpec } from '../graphSpec/hostSpec'
import { specWith } from '../graphSpec/specPath'
import { GraphSpecType, declaredOnly, specRead } from '../graphSpec/specType'
import {
  canonicalRegion,
  showTrackInLinearView,
} from '../launchFromGraph/launchFromGraph'
import { graphTrackChoices } from './graphTrackChoices'
import { GraphPane, fileName, formatSpanBp } from './model'
import { TUBE_MAP_MODES } from './pane/paneBase'

import type { SubgraphRegion } from '../GetSubgraph'
import type { SpecPath } from '../graphSpec/specPath'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { AnyTrackConfig } from '@jbrowse/core/configuration'
import type { FileLocation } from '@jbrowse/core/util/types'
import type { Instance, SnapshotIn } from '@jbrowse/mobx-state-tree'

export default function stateModelFactory() {
  const base = types.compose(
    'GraphGenomeView',
    BaseViewModel,
    GraphPane,
    types.model({
      /**
       * #property
       * the view's type, `GraphGenomeView`
       */
      type: types.literal('GraphGenomeView'),
      /**
       * #property
       * a whole GFA the view loads on attach, kept so the source round-trips
       * through a session snapshot
       */
      gfaLocation: types.maybe(types.frozen<FileLocation>()),
      /**
       * #property
       * reads aligned to `gfaLocation` as GAF, which the tube map layouts
       * draw under the paths; read whole, up to 50 MB, with the file
       */
      readsLocation: types.maybe(types.frozen<FileLocation>()),
      /**
       * #property
       * the reference window the file or the cut was stated beside
       */
      loadedRegion: types.maybe(types.frozen<SubgraphRegion>()),
      /**
       * #property
       * a session track the view cuts `loadedRegion` from once, as 4.0
       * sessions and the docs' figure specs state it. Following the linear
       * view is the track's job (LinearGraphDisplay)
       */
      loadedTrackId: types.optional(types.string, ''),
      /**
       * #property
       * how the graph is drawn, a whole bandage-core graph spec, read through
       * core's reader; unset, GGV's defaults
       */
      spec: types.optional(GraphSpecType, () => ggvSpec({})),
    }),
  )
  return base
    .preProcessSnapshot((snap: SnapshotIn<typeof base>) =>
      specRead(
        declaredOnly('GraphGenomeView', Object.keys(base.properties), snap),
      ),
    )
    .views(self => ({
      get hostSpec() {
        return self.spec
      },
      // Ceiling on the drawing pane, in css px, for a session or a figure
      // that wants a shorter one than the drawing asks for. Unset means the
      // built-in MAX_CANVAS_HEIGHT.
      //
      // Why this is a knob rather than a smaller default: the pane is as
      // tall as the drawing's own aspect ratio (see canvasHeight), which is
      // right, but one very long node in a cut of short ones makes that
      // aspect ratio all arc: the HPRC CHM13 figure draws a 142 kb allele
      // among sub-kb backbone segments, pins the 600 px ceiling and spends
      // most of it on the loop. Lowering the ceiling scales the whole
      // drawing down, the trade that figure wants and the wrong default for
      // a graph whose height carries information.
      get paneHeight() {
        return self.spec.height
      },
    }))
    .actions(self => ({
      writeSpec(path: SpecPath, value: unknown) {
        self.spec = specWith(self.spec, path, value, self.samplesUrl)
      },
    }))
    .volatile(() => ({
      widthMeasured: false,
    }))
    .actions(self => {
      const setBaseWidth = self.setWidth
      return {
        setWidth(width: number) {
          setBaseWidth(width)
          self.widthMeasured = true
        },
      }
    })
    .views(self => ({
      get rpcSessionId() {
        return self.id
      },
      // a view is not its own containing view
      get paneWidth() {
        return self.width
      },
      // until then the width is BaseViewModel's 800 px default
      get paneMeasured() {
        return self.widthMeasured
      },
      get sourceTrack(): AnyTrackConfig | undefined {
        return self.loadedTrackId
          ? self.sessionTrack(self.loadedTrackId)
          : undefined
      },
      // the session's graph tracks the import form offers
      get graphTracks() {
        return graphTrackChoices(getSession(self).tracks)
      },
      get canRetryLoad() {
        return (
          self.gfaLocation !== undefined ||
          (self.loadedTrackId !== '' && self.loadedRegion !== undefined)
        )
      },
    }))
    .views(self => ({
      get hasPendingSource() {
        return self.canRetryLoad && !self.graph && !self.loadCanceled
      },
      menuItems() {
        return [...self.exportMenuItems(), ...self.launchMenuItems()]
      },
    }))
    .actions(self => {
      const clearPane = self.clearGraph
      function loadRegion(
        region: SubgraphRegion | undefined,
      ): Promise<unknown> | undefined {
        if (self.gfaLocation) {
          // a whole file has no assembly to name the view by
          if (!self.displayName) {
            self.setDisplayName(fileName(self.gfaLocation))
          }
          return self.loadGFAFromLocation(
            self.gfaLocation,
            region,
            self.readsLocation,
          )
        }
        if (!self.loadedTrackId || !region) {
          return undefined
        }
        const adapter = self.sourceAdapter
        const span = region.end - region.start
        const problem = self.offReference(region)
        if (!adapter) {
          self.setError(
            new Error(
              `The track this graph was cut from, "${self.loadedTrackId}", is not in this session`,
            ),
          )
        } else if (problem) {
          self.setError(new Error(problem))
        } else if (span > self.maxRegionBp) {
          self.setError(
            new Error(
              `Region too large (${formatSpanBp(span)}) — zoom in to view graph (max ${formatSpanBp(self.maxRegionBp)})`,
            ),
          )
        } else {
          self.markCut()
          return self.cutSubgraph(
            adapter,
            region,
            self.cutOptions,
            self.statedCutFoldBp,
          )
        }
        return undefined
      }
      return {
        // the stated source goes too, or a reloaded session would load the
        // dismissed graph again, and so does a name taken from its file
        clearGraph() {
          clearPane()
          if (
            self.gfaLocation &&
            self.displayName === fileName(self.gfaLocation)
          ) {
            self.displayName = undefined
          }
          self.gfaLocation = undefined
          self.readsLocation = undefined
          self.loadedRegion = undefined
          self.loadedTrackId = ''
        },
        // The graph keeps the region by the session's names, which hover sync
        // and launches compare with, so a stated alias resolves first, once
        // its assembly's refName aliases have loaded.
        load(): Promise<unknown> | undefined {
          const stated = self.loadedRegion
          const session = getSession(self)
          const { assemblyManager } = session
          const assembly =
            stated && assemblyManager.has(stated.assemblyName)
              ? assemblyManager.get(stated.assemblyName)
              : undefined
          return stated && assembly?.initialized === false
            ? assemblyManager
                .waitForAssembly(stated.assemblyName)
                .catch(() => undefined)
                .then(() =>
                  isAlive(self) && self.loadedRegion === stated
                    ? loadRegion(canonicalRegion(session, stated))
                    : undefined,
                )
            : loadRegion(stated && canonicalRegion(session, stated))
        },
      }
    })
    .actions(self => ({
      retryLoad() {
        void self.load()
      },
      setGfaLocation(location: FileLocation, reads?: FileLocation) {
        self.gfaLocation = location
        self.readsLocation = reads
      },
      relayoutFrom(_from: LayoutModeValue) {
        if (self.loadedTrackId) {
          return self.cutStale ? self.load() : self.recomputeLayout()
        }
        // a whole file is not cut again, so its walks fold here as the layout
        // now chosen folds them, before any reads are laid over them
        self.refold()
        return (
          // reads that land once a tube map is left draw nothing to lay out
          self
            .readWholeReads()
            ?.then(() =>
              isAlive(self) && TUBE_MAP_MODES.has(self.chosenLayoutMode)
                ? self.recomputeLayout()
                : undefined,
            ) ?? self.recomputeLayout()
        )
      },
      // Stated as the source once it loads, so a saved session reopens it; a
      // URL that fails stays in the import form to be corrected, and one
      // stopped or replaced names nothing on screen.
      async openGfaLocation(location: FileLocation, reads?: FileLocation) {
        const landed = await self.loadGFAFromLocation(
          location,
          undefined,
          reads,
        )
        if (landed && isAlive(self) && self.hasGraph) {
          this.setGfaLocation(location, reads)
          if (!self.displayName) {
            self.setDisplayName(fileName(location))
          }
        }
      },
      // The form's way to a graph track: the linear view draws it at every
      // zoom, so this view, still empty, gives way to it
      showTrackInLinearView(trackId: string, assembly: string, loc: string) {
        const session = getSession(self)
        showTrackInLinearView({ session, trackId, assembly, loc })
        if (isViewContainer(session)) {
          session.removeView(self)
        }
      },
      // Here rather than when the rendering backend starts: the canvas only
      // mounts once there is a graph, so a view whose graph must be fetched
      // would never fetch it.
      afterAttach() {
        if (!self.graph) {
          void self.load()
        }
      },
    }))
}

export type GraphGenomeViewModel = Instance<
  ReturnType<typeof stateModelFactory>
>
