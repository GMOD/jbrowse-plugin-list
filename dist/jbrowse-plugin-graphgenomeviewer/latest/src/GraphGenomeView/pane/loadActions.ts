import { loadedInFullText } from '@jbrowse/bandage-core/abridgedKey'
import { bubbleSegmentIds } from '@jbrowse/bandage-core/bubbles/bubbleLabel'
import { sameBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import {
  columnPick,
  foldedCut,
  foldsThreads,
} from '@jbrowse/bandage-core/foldedCut'
import { siteGenes } from '@jbrowse/bandage-core/genes/siteGenes'
import { resolveGraphSpec } from '@jbrowse/bandage-core/grammar/resolve'
import { regionLabel } from '@jbrowse/bandage-core/hoverText'
import { trimToWindow } from '@jbrowse/bandage-core/layout/trimToWindow'
import { walkRowLayoutOf } from '@jbrowse/bandage-core/layout/walkRowLayout'
import { walkRowsOf } from '@jbrowse/bandage-core/layout/walkRowRuns'
import { layoutModeByValue } from '@jbrowse/bandage-core/layoutModes'
import { panSNContig } from '@jbrowse/bandage-core/pansn'
import {
  anchorFromPaths,
  chooseReferencePath,
  pathOrigin,
} from '@jbrowse/bandage-core/pathAnchoring'
import { loadGraph } from '@jbrowse/bandage-core/pipeline'
import { assemblyWalk, refNameBinding } from '@jbrowse/bandage-core/reference'
import { specTubeMapFold } from '@jbrowse/bandage-core/tubeMap/fold'
import {
  walkEventBoundBp,
  withWalkEvents,
} from '@jbrowse/bandage-core/walkEvents'
import { readConfObject } from '@jbrowse/core/configuration'
import {
  getEnv,
  getRpcSessionId,
  getSession,
  statusMessageText,
} from '@jbrowse/core/util'
import { openLocation } from '@jbrowse/core/util/io'
import { parseSamplesTsv } from '@jbrowse/core/util/samplesTsv'
import { getTrackName } from '@jbrowse/core/util/tracks'
import { flow, isAlive } from '@jbrowse/mobx-state-tree'

import { namesReads } from '../../GetGraphReads'
import { COARSE_EVENTS_BP, namesEvents } from '../../GetWalkEvents'
import { adapterTypeName } from '../../adapterNames'
import { GafFile } from '../../gaf/gafFile'
import { trackAdapterSnapshot } from '../../graphTrackConfig'
import {
  displacedCount,
  hollowByHaplotype,
  regionTooLargeFor,
} from '../../hollowWalks'
import { locationIsSet } from '../../locationName.ts'
import { isMissingFile } from '../../missingFile.ts'
import { DrawLimitError } from '../../nodeLimitError'
import { receivedFold } from '../../sentFold.ts'
import { geneModelsFrom, withCoding } from '../genes/geneFeatures'
import { gfaText } from '../gfaText'
import { hostWindow } from '../host'
import { repeatArraysFrom } from '../repeats/repeatFeatures'
import {
  graphOfPaths,
  tubeMapPanelGroups,
  withTubeMapPanels,
} from '../tubeMapPanels'
import { walkRowsGraph } from '../walkRowsCut.ts'
import { holdReference } from './fitViews'
import { mirroredLayout } from './mirrored'
import {
  EMPTY_BATCH,
  TUBE_MAP_MODES,
  bubblePrefix,
  fileName,
  forceLayouts,
} from './paneBase'
import { withSettingActions } from './settingActions'

import type { SubgraphCutOptions, SubgraphRegion } from '../../GetSubgraph'
import type { WalkCut } from '../../GfaTabixAdapter/walkCut.ts'
import type { GafReads } from '../../gaf/gafFile'
import type { AbridgedCut } from '../../hollowWalks'
import type { FoldCut } from '../../sentFold.ts'
import type { TrackGene } from '../genes/geneFeatures'
import type { PaneLayout } from '../tubeMapPanels'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { FoldedCut } from '@jbrowse/bandage-core/foldedCut'
import type { SiteGeneRead } from '@jbrowse/bandage-core/genes/siteGenes'
import type { FitSize } from '@jbrowse/bandage-core/layout/fitAssumptions'
import type {
  EngineRequest,
  EngineSettings,
} from '@jbrowse/bandage-core/pipeline'
import type { ThreadEvent } from '@jbrowse/bandage-core/threadFold'
import type {
  Graph,
  LayoutResult,
  PathOrigin,
} from '@jbrowse/bandage-core/types'
import type { WalkEvents } from '@jbrowse/bandage-core/walkEvents'
import type { Feature } from '@jbrowse/core/util'
import type { FileLocation } from '@jbrowse/core/util/types'

// a host panning back and forth over a few snapped cuts
const KEPT_CUTS = 4

// The width of the pane each force layout was fitted to and the bp the host's
// window took in, which a cut whose kept sites the layout sizes in px is laid
// out again for when either changes
export const laidOutFor = new WeakMap<
  object,
  { width: number; viewBp: number | undefined }
>()

// A view zoomed within a held cut by more than this share of the bp its
// window took in when the cut was laid out has its kept sites laid out again
export const KEPT_VIEW_SLACK = 0.05

const atViews = new WeakMap<Graph, Map<number, Graph>>()

/**
 * The graph as a host draws it with its window taking in `viewBp`: a cut
 * whose fold kept sites, with its fold's `drawn` at that bp, so the layout
 * sizes their capsules and arches in px at the scale the track now draws, as a
 * view zooms within a held cut; one graph a bp, so the force cache holds
 */
export function atViewBp(graph: Graph, viewBp: number | undefined) {
  const fold = graph.variantFold
  const bp = viewBp === undefined ? undefined : Math.round(viewBp)
  if (
    !fold?.drawn ||
    bp === undefined ||
    bp <= 0 ||
    bp === Math.round(fold.drawn.viewBp)
  ) {
    return graph
  }
  const held = atViews.get(graph) ?? new Map<number, Graph>()
  atViews.set(graph, held)
  const at = held.get(bp) ?? {
    ...graph,
    variantFold: { ...fold, drawn: { ...fold.drawn, viewBp: bp } },
  }
  held.set(bp, at)
  return at
}

// A window's runs folded to threads, with what their read left hollow
type FoldedRuns = FoldedCut & { abridged?: AbridgedCut }

interface ParsedCut {
  graph: Graph
  walkCut: WalkCut | undefined
  abridged: AbridgedCut | undefined
  region: SubgraphRegion | undefined
  loadedReferencePath: string | undefined
  foldedBelowBp: number | undefined
  foldRefusal: string | undefined
  threadEvents: ThreadEvent[] | undefined
  unfoldedGraph: Graph | undefined
  cutWalks: PathOrigin[] | undefined
  cutFoldBelowBp: number
  readsShown: { shown: number; total: number } | undefined
  haplotypes?: readonly string[]
  // cut from a track's coarse tier
  coarse?: boolean
}

const withEngineSettings = withSettingActions
  .views(self => ({
    get engineSettings() {
      const { layout, deletions } = self.fullSpec
      return { layout, deletions }
    },
  }))
  .actions(() => ({
    // Whether the cut on screen, which left a walk asked for hollow, is about
    // to give way to a narrower one that may read it: a host's to say
    narrowsMissedCut() {
      return false
    },
  }))

export const withLoadActions = withEngineSettings.actions(self => {
  let loadController = new AbortController()
  // the samples TSV location the table was read from, or is being read from
  let sampleTableKey: string | undefined
  // The engine run the live layout waits on, which alone writes the status
  // line, and each run by the promise the force cache hands every request
  // that shares it. A run no live layout waits on is aborted, so it neither
  // holds the worker nor writes the status line.
  let awaitedRun: AbortController | undefined
  const runOf = new WeakMap<Promise<unknown>, AbortController>()

  function awaitRun(run?: AbortController) {
    if (run !== awaitedRun) {
      awaitedRun?.abort()
      awaitedRun = run
    }
  }

  // A StatusCallback takes an RpcStatus, which `statusMessageText` reads
  function callEngine(request: EngineRequest, run: AbortController) {
    const { rpcManager } = getSession(self)
    return rpcManager.call(getRpcSessionId(self), 'GraphComputeLayout', {
      ...request,
      signal: run.signal,
      statusCallback: status => {
        if (run === awaitedRun) {
          self.setStatusMessage(statusMessageText(status) ?? '')
        }
      },
    }) as Promise<{ result: LayoutResult; duration: number }>
  }

  // the node cap is a drawing's cost
  function assertDrawable(graph: Graph) {
    if (graph.nodes.length > self.maxGraphNodes) {
      const ways =
        self.chosenDrawing === 'bandage' && graph.paths?.length
          ? 'Pick Drawing → Haplotype threads, which folds what this zoom cannot show, zoom in to a smaller region'
          : layoutModeByValue('walkrows').available(graph)
            ? 'Pick Layout → Walk rows, zoom in to a smaller region'
            : 'Zoom in to a smaller region'
      throw new DrawLimitError(
        `Graph too large to draw: ${graph.nodes.length.toLocaleString()} nodes (limit ${self.maxGraphNodes.toLocaleString()}). ${ways}, or raise the node limit in Graph settings.`,
      )
    }
  }

  // The force cache hands back an aborted run until it settles. One that
  // fails is dropped from the cache, so a request still wanted asks again.
  function* forceRun(
    graph: Graph,
    settings: EngineSettings,
    fit: FitSize,
    wanted: () => boolean,
  ) {
    let forced: { result: LayoutResult; duration: number } | undefined
    while (!forced) {
      const fresh = new AbortController()
      const pending = forceLayouts.layout(
        graph,
        settings,
        r => callEngine(r, fresh),
        fit,
      )
      const run = runOf.get(pending) ?? fresh
      runOf.set(pending, run)
      const rejoined = run.signal.aborted
      awaitRun(run)
      forced = (yield rejoined
        ? pending.catch((e: unknown) => {
            if (wanted()) {
              return undefined
            }
            throw e
          })
        : pending) as { result: LayoutResult; duration: number } | undefined
    }
    return forced
  }

  // Single dispatch point for every layout mode. A mode that returns a
  // result computed it locally; one that returns undefined can't draw this
  // graph and hands off to the remote FMMM engine, which is also how
  // 'force' is expressed. See LAYOUT_MODES.
  function* computeLayout(graph: Graph, wanted: () => boolean) {
    const start = performance.now()
    const tubeMap = TUBE_MAP_MODES.has(self.chosenLayoutMode)
    // a tube map draws the window; the cut's context is for walk rows
    const region = self.axisRegionOf(graph)
    const drawn = tubeMap && region ? trimToWindow(graph, region) : graph
    // the spec's fold, `auto` by the px the drawing has: on the reference
    // axis under a linear view the region at its bp scale, wider than the
    // pane by the cut's context, else the pane. None beside reads, which are
    // placed by the cut's segment names that a fold renames.
    const { host } = self
    const width =
      self.chosenLayoutMode === 'tubemapref' && host && region
        ? (region.end - region.start) / host.bpPerPx
        : self.paneWidth
    const fold = tubeMap
      ? specTubeMapFold(drawn, {
          transform: self.statedSpec.transform,
          layout: { mode: self.chosenLayoutMode },
          ...(width > 0 ? { width } : {}),
        })
      : undefined
    const laid = fold?.graph ?? drawn
    // the spec resolved on the graph a tube map lays out, whose tubes it
    // routes, colours and widens, beside the sample table a column names
    const samples = self.sampleTable
    const tubeMapOf = (g: Graph) =>
      layoutModeByValue(self.chosenLayoutMode).run(g, region, {
        spec: resolveGraphSpec(self.statedSpec, g).spec,
        samples,
      })
    const runs = self.walkCut?.walkRowRuns
    const local =
      self.chosenLayoutMode === 'walkrows' && runs
        ? walkRowLayoutOf(graph, walkRowsOf(runs), self.graphRegion)
        : tubeMap
          ? tubeMapOf(laid)
          : layoutModeByValue(self.chosenLayoutMode).run(laid, region, {
              keepRows: self.host ? self.layoutResult?.sampleRows : undefined,
            })
    if (local) {
      awaitRun()
      const withFold = (r: LayoutResult) =>
        fold && r.tubeMap ? { ...r, tubeMap: { ...r.tubeMap, fold } } : r
      const whole = withFold(local)
      const split = self.tubeMapPanelSplit
      const result: PaneLayout =
        tubeMap && split
          ? withTubeMapPanels(
              whole,
              tubeMapPanelGroups(laid, split).map(group => {
                const panel = tubeMapOf(graphOfPaths(laid, group.paths))
                return { ...group, result: panel && withFold(panel) }
              }),
            )
          : whole
      return {
        result,
        duration: performance.now() - start,
        mode: self.chosenLayoutMode,
      }
    }
    // walk rows and tube maps fall back here for a graph with no walks
    assertDrawable(graph)
    const settings = self.engineSettings
    const fit = self.layoutFit
    // kept sites sized at the scale the track draws now, which a zoom within
    // a held cut changes
    const bp = viewBp()
    const atView = atViewBp(graph, bp)
    const laidFor = { width: fit.width, viewBp: bp }
    const hit = forceLayouts.ready(atView, settings, fit)
    if (hit) {
      awaitRun()
      laidOutFor.set(hit, laidFor)
      return {
        result: hit,
        duration: performance.now() - start,
        mode: 'force' as const,
      }
    }
    const forced = yield* forceRun(atView, settings, fit, wanted)
    laidOutFor.set(forced.result, laidFor)
    return { ...forced, mode: 'force' as const }
  }

  // Which layout request is the live one. A layout is async and nothing in
  // the UI waits for it, so several are routinely in flight: every engine
  // setting lays the graph out again on change, and a force layout takes
  // seconds where an anchored one is instant.
  //
  // The graph identity below is not enough to order them, because the
  // competing requests are usually layouts of the SAME graph. Left to
  // resolve order the last one to FINISH won rather than the last one
  // asked for, so switching away from a slow force layout — to an anchored
  // mode, a cheaper bubble spread, a lower quality — drew the abandoned
  // one over the top of the chosen one seconds later, with the dropdown
  // still naming the choice that was discarded.
  let liveRequest = 0
  let liveRequestPending = false
  // the error the last failed layout raised, which the next one to land clears
  let layoutError: unknown
  // a haplotype's genes by track and contig span
  const walkGeneCache = new Map<string, TrackGene[]>()
  // the reads of other tracks in flight, each aborted when the next of its
  // kind replaces it
  const trackReads = {
    walk: new AbortController(),
    own: new AbortController(),
    site: new AbortController(),
    genes: new AbortController(),
    repeats: new AbortController(),
  }

  function restartTrackRead(kind: keyof typeof trackReads) {
    trackReads[kind].abort()
    trackReads[kind] = new AbortController()
    return trackReads[kind].signal
  }

  function abortTrackReads() {
    for (const controller of Object.values(trackReads)) {
      controller.abort()
    }
  }

  function dropLayoutOfReplacedGraph() {
    if (self.graph !== self.laidOutGraph) {
      self.laidOutGraph = undefined
      self.layoutResult = undefined
      self.drawnLayoutMode = undefined
    }
  }

  // Applied under a guard because a layout is async and the user can load a
  // different graph, or ask for a different layout of it, while one is in
  // flight; the stale result must not land.
  function* layoutInto(graph: Graph) {
    const request = ++liveRequest
    liveRequestPending = true
    const isLive = () => self.graph === graph && request === liveRequest
    const { signal } = loadController
    let computed
    try {
      // walk rows draw a bar per walk, not a node each
      if (self.modeDrawsNodes) {
        assertDrawable(graph)
      }
      computed = yield* computeLayout(graph, () => isLive() && !signal.aborted)
    } catch (e) {
      // A discarded layout's failure is not the user's problem: the drawing
      // they asked for is on screen or on its way, and raising a banner
      // over it reports a graph as broken because a setting they moved on
      // from could not be drawn. An aborted one was discarded by the load
      // that replaced it, even when the graph is still the same object.
      if (!isLive() || signal.aborted) {
        return false
      }
      awaitRun()
      layoutError = e
      dropLayoutOfReplacedGraph()
      throw e
    } finally {
      if (request === liveRequest) {
        liveRequestPending = false
        settle()
      }
    }
    const live = isLive()
    if (live) {
      if (layoutError !== undefined && self.error === layoutError) {
        self.error = undefined
      }
      layoutError = undefined
      const previous = self.layoutResult
      const before = self.screenTransform
      const result =
        computed.mode === 'force' && self.hostReversed
          ? mirroredLayout(computed.result)
          : computed.result
      const laidFor = laidOutFor.get(computed.result)
      if (laidFor) {
        laidOutFor.set(result, laidFor)
      }
      if (self.snapsHostCut) {
        holdReference(graph, result, self.axisRegionOf(graph))
      }
      self.laidOutGraph = graph
      self.laidOutAbridged = self.abridged
      self.layoutResult = result
      self.drawnLayoutMode = computed.mode
      self.setLayoutMs(computed.duration)
      self.followNewLayout(previous)
      self.morphFrom(previous, before)
    }
    return live
  }

  // The walk a path graph's track puts on the region's assembly: the one
  // that names it, else the one chooseReferencePath infers
  function loadedReference(graph: Graph, region: SubgraphRegion) {
    const paths = graph.anchorPaths
    if (graph.anchoredBy !== 'paths' || !paths) {
      return undefined
    }
    // a cut may hold walks of the assembly's other sequences too, where they
    // share nodes with the window's
    const onContig = paths.filter(
      ({ name }) =>
        refNameBinding([panSNContig(pathOrigin(name).name)])(region.refName) !==
        undefined,
    )
    const assembly = self.assemblySpellings(region.assemblyName)
    return (
      assemblyWalk({ ...graph, anchorPaths: onContig }, assembly) ??
      assemblyWalk(graph, assembly) ??
      chooseReferencePath(paths, region.assemblyName)
    )?.name
  }

  // A cut parsed, its reference walk named: a tag-anchored walk-file cut
  // anchors on its nodes' tags, and names its walk on the region's assembly
  // so walk keys measure against it
  function parseCut(
    source: string | WalkCut,
    name: string,
    region: SubgraphRegion | undefined,
    whole = false,
  ) {
    const referencePath = self.referencePath || region?.assemblyName
    const parsed =
      typeof source !== 'string' && source.walkRowRuns && !whole
        ? walkRowsGraph(source, name, referencePath)
        : loadGraph(source, name, { referencePath })
    if (
      parsed.anchoredBy === 'tags' &&
      !parsed.referencePath &&
      parsed.paths?.length &&
      region
    ) {
      parsed.referencePath = assemblyWalk(
        parsed,
        self.assemblySpellings(region.assemblyName),
      )?.name
    }
    return parsed
  }

  // Replaces the graph on screen and the cut it came from, and drops the
  // annotations read beside the last graph. It drops the hover and the
  // selection too, because hoveredEdge is an index into graph.edges and
  // hoveredNode/selectedNode are ids, which would point the tooltip and the
  // highlight at whatever sits there in the new graph.
  function resetCut(cut?: ParsedCut) {
    self.cutGraph = cut?.graph
    self.graph = cut && self.stepped(cut.graph)
    self.walkCut = cut?.walkCut
    self.abridged = cut?.abridged
    self.graphRegion = cut?.region
    self.graphHaplotypes = cut?.haplotypes
    self.loadedReferencePath = cut?.loadedReferencePath
    self.foldedBelowBp = cut?.foldedBelowBp
    self.coarseTierCut = !!cut?.coarse
    self.foldRefusal = cut?.foldRefusal
    self.threadEvents = cut?.threadEvents
    self.unfoldedGraph = cut?.unfoldedGraph
    self.cutWalks = cut?.cutWalks
    self.cutFoldBelowBp = cut?.cutFoldBelowBp ?? 0
    self.readsShown = cut?.readsShown
    self.indexBubbles = undefined
    self.geneTrackFeatures = undefined
    self.walkGeneFeatures = undefined
    self.ownGeneFeatures = undefined
    self.siteGeneFeatures = undefined
    self.labelsAwaitReads = true
    walkGeneCache.clear()
    abortTrackReads()
    self.repeatArrays = undefined
    self.clearInteractionState()
  }

  function* wholeReadsOnto(
    graph: Graph,
    readsOf: (graph: Graph) => Promise<GafReads>,
    // the load's own, since by the time a replaced load's read aborts
    // loadController is the next one's
    signal: AbortSignal,
  ) {
    self.setStatusMessage('Reading alignments')
    try {
      const { records, total } = (yield readsOf(graph)) as GafReads
      // the layout gone on to draws no reads, and may be running over the
      // graph this would replace
      if (self.graph === graph && TUBE_MAP_MODES.has(self.chosenLayoutMode)) {
        const read = { ...graph, reads: records }
        if (self.laidOutGraph === graph) {
          self.laidOutGraph = read
        }
        self.cutGraph = read
        self.graph = read
        self.readsShown = { shown: records.length, total }
      }
      lastReadsFailure = undefined
    } catch (e) {
      if (!signal.aborted) {
        readsFailed(e)
      }
    }
  }

  // A read of reads that failed is said once, as a failed samples table is,
  // and not again on every cut while it keeps failing the same way
  let lastReadsFailure: string | undefined

  // What a Load just did, said once as its drawing lands over the cut
  // `before` it: the haplotype read in full, with how many it pushed out, or why it
  // stays hollow, which the key goes on saying. A host about to cut a
  // narrower region for it says nothing yet.
  function sayLoaded(before: AbridgedCut | undefined, narrows: boolean) {
    const haplotype = self.loadingInFull
    const { abridged } = self
    if (haplotype !== undefined && abridged && !narrows) {
      const hollow = hollowByHaplotype(abridged).some(
        held => held.haplotype === haplotype,
      )
      const session = getSession(self)
      self.loadingInFull = undefined
      if (!hollow) {
        session.notify(
          loadedInFullText(haplotype, displacedCount(before, abridged)),
          'success',
        )
      } else if (self.missedNote) {
        session.notify(self.missedNote, 'warning')
      }
    }
  }

  // A failed read of the events file is said once, as a failed read of
  // reads is, and the cut is drawn without the changes it would have drawn
  let lastEventsFailure: string | undefined
  function eventsFailed(e: unknown) {
    const message = `Large changes in haplotypes are not drawn: the events file did not load (${String(e)})`
    if (message !== lastEventsFailure) {
      lastEventsFailure = message
      getSession(self).notify(message, 'warning')
    }
  }

  function readsFailed(e: unknown) {
    const message = `Reads are not drawn: the GAF did not load (${String(e)})`
    if (message !== lastReadsFailure) {
      lastReadsFailure = message
      getSession(self).notify(message, 'warning')
    }
  }

  // `readsOf` fetches the reads over the parsed graph before its one
  // layout, since the tube map lays them out with the paths. `foldBelowBp`
  // is what a host's zoom cannot show: variants under it fold into the
  // reference, and the drawing is clipped to the region it was cut for. On
  // a cut of the coarse tier, a fold the zoom sized also keeps the largest
  // site in each column of the reference that size draws 24 px wide (core's
  // columnPick), so a wide view shows where its largest sites lie; a fold
  // stated in bp keeps what it says, and a cut of the fine tier is folded as
  // before
  // the bp a linear view's window takes in, as the drawing's windowScale
  // reads it against the pane the layout is sized for
  function viewBp() {
    return self.host ? hostWindow(self.host)?.span : undefined
  }

  function deriveGraph(
    source: string | WalkCut,
    name: string,
    region: SubgraphRegion | undefined,
    foldBelowBp: number,
    withReads: boolean,
    whole = false,
    coarse = false,
  ) {
    const parsed = parseCut(source, name, region, whole)
    const loaded = region ? loadedReference(parsed, region) : undefined
    const anchored =
      !self.referencePath &&
      loaded !== undefined &&
      loaded !== parsed.referencePath
        ? anchorFromPaths(parsed, loaded)
        : parsed
    return {
      ...foldedCut(anchored, withReads ? 0 : foldBelowBp, {
        region,
        threads: self.foldsToThreads,
        sites: self.foldSites,
        encoding: self.chosenSite,
        referenceGaps:
          (typeof source === 'string' ? undefined : source.referenceGaps) ??
          'unread',
        movedCopies:
          typeof source === 'string' ? undefined : source.movedCopies,
        ...(coarse && self.foldFollowsZoom && foldBelowBp > 0
          ? {
              pick: columnPick(foldBelowBp),
              // how the track draws the cut, which the layout draws kept
              // sites' capsules and arches to scale for
              ...(region && viewBp()
                ? {
                    drawn: {
                      start: region.start,
                      end: region.end,
                      viewBp: viewBp()!,
                    },
                  }
                : {}),
            }
          : {}),
      }),
      loadedReferencePath: loaded,
    }
  }

  // where a cut's fold reads which of the reference is N
  function sequenceOf({ assemblyName, refName }: SubgraphRegion) {
    const assembly = getSession(self).assemblyManager.get(assemblyName)
    const sequence = assembly?.configuration?.sequence
    return assembly && sequence
      ? {
          adapterConfig: readConfObject(sequence, 'adapter') as Record<
            string,
            unknown
          >,
          refName: assembly.getSeqAdapterRefName(
            assembly.getCanonicalRefName2(refName),
          ),
        }
      : undefined
  }

  // `source` is a cut, or the fold of a cut read as runs
  function* parsedCut(
    source: string | WalkCut | FoldedRuns,
    name: string,
    region: SubgraphRegion | undefined,
    readsOf?: (graph: Graph) => Promise<GafReads>,
    foldBelowBp = 0,
    haplotypes?: readonly string[],
    coarse = false,
  ) {
    const { signal } = loadController
    const tables =
      typeof source !== 'string' && 'nodes' in source ? source : undefined
    const walkCut = tables?.walkRowRuns ? tables : undefined
    const {
      graph,
      loadedReferencePath,
      foldedBelowBp,
      foldRefusal,
      threadEvents,
      unfoldedGraph,
      cutWalks,
    } =
      typeof source !== 'string' && 'graph' in source
        ? { ...source, loadedReferencePath: undefined }
        : deriveGraph(
            source,
            name,
            region,
            foldBelowBp,
            !!readsOf,
            false,
            coarse,
          )
    let readsShown: { shown: number; total: number } | undefined
    if (readsOf) {
      self.setStatusMessage('Reading alignments')
      try {
        const { records, total } = (yield readsOf(graph)) as GafReads
        graph.reads = records
        readsShown = { shown: records.length, total }
        lastReadsFailure = undefined
      } catch (e) {
        if (signal.aborted) {
          return undefined
        }
        readsFailed(e)
      }
      if (signal.aborted) {
        return undefined
      }
    }
    return {
      graph,
      walkCut,
      abridged: typeof source === 'string' ? undefined : source.abridged,
      region,
      loadedReferencePath,
      foldedBelowBp,
      foldRefusal,
      threadEvents,
      unfoldedGraph,
      cutWalks,
      cutFoldBelowBp: foldBelowBp,
      readsShown,
      ...(haplotypes ? { haplotypes } : {}),
    } satisfies ParsedCut
  }

  // `keepSelection` for a re-cut of the same source: node ids survive one
  // where edge indexes do not, so the selection is found again by id.
  function* showCut(
    cut: ParsedCut,
    keepSelection: boolean,
    // reads over the cut that need no layout, started with it so a layout
    // that fails or runs long neither drops nor delays them
    alongside?: () => Promise<unknown>,
  ) {
    const { signal } = loadController
    const selected = keepSelection ? self.selectedNode : null
    const before = self.abridged
    resetCut(cut)
    // the graph on screen, which a merge or unstrand step makes another
    // object than the cut's, with node ids of its own
    const graph = self.graph ?? cut.graph
    // a re-cut keeps the bubbles still in it open
    const names = new Set(graph.nodes.map(n => n.name))
    self.openBubbles = self.openBubbles.filter(b =>
      bubbleSegmentIds(b).some(id => names.has(id)),
    )
    // against the new graph's own nodes: nodeById reads through the layout,
    // which is still the last graph's
    if (selected !== null && graph.nodes.some(n => n.id === selected)) {
      self.selectedNode = selected
    }
    self.setStatusMessage('Computing layout')
    const reads = alongside?.()
    reads?.catch(() => undefined)
    const landed = yield* layoutInto(graph)
    // a setting changed meanwhile draws the same cut by a layout of its own
    if (landed || !signal.aborted) {
      sayLoaded(before, self.narrowsMissedCut())
    }
    // a load superseded mid-layout leaves the status to the one replacing it
    if (reads && !signal.aborted) {
      self.setStatusMessage('Reading annotations')
      yield reads
    }
  }

  function* parseAndLayout(
    source: string | WalkCut,
    name: string,
    region: SubgraphRegion | undefined,
    alongside?: () => Promise<unknown>,
    readsOf?: (graph: Graph) => Promise<GafReads>,
  ) {
    const cut = yield* parsedCut(
      source,
      name,
      region,
      readsOf,
      self.statedCutFoldBp ?? 0,
    )
    if (cut) {
      yield* showCut(cut, false, alongside)
    }
  }

  // Cuts a host may come back to, by what they were cut from, each the
  // graph its force layouts are cached against, the oldest dropped first
  const keptCuts = new Map<string, ParsedCut>()

  function keepCut(key: string, cut: ParsedCut) {
    keptCuts.delete(key)
    keptCuts.set(key, cut)
    for (const old of keptCuts.keys()) {
      if (keptCuts.size > KEPT_CUTS) {
        keptCuts.delete(old)
      }
    }
    return cut
  }

  // whether the live load is still fetching, parsing or reading annotations,
  // its spinner one a layout of the graph already on screen must not clear
  let loadInFlight = false

  // A load's signal is the one record of whether it is live: the next load, a
  // stop, a clear and the pane's end each abort it here. Every change in the
  // settings dialog re-cuts, a remote cut takes seconds, and the last one to
  // finish is not the last one asked for. A layout started after a stop is
  // aborted with the next load like any other
  function replaceLoadController() {
    loadController.abort()
    awaitRun()
    loadController = new AbortController()
  }

  function beginLoad() {
    replaceLoadController()
    const { signal } = loadController
    loadInFlight = true
    self.loadCanceled = false
    return { isLive: () => !signal.aborted, signal }
  }

  // The spinner stays up while a load or the layout last asked for is in
  // flight. Clearing it sooner reports "done" while the layout the user
  // asked for is still computing, the common case when a cheap choice
  // follows an expensive one.
  function settle() {
    if (!loadInFlight && !liveRequestPending) {
      self.finishLoading()
    }
  }

  function endLoad() {
    loadInFlight = false
    settle()
  }

  // Runs `body` as a load. It raises the spinner and clears the error first,
  // and while it is the live load it reports a failure and ends the spinner.
  function* runLoad<T>(
    label: string,
    body: (load: {
      isLive: () => boolean
      signal: AbortSignal
    }) => Generator<PromiseLike<unknown>, T, unknown>,
  ) {
    const load = beginLoad()
    self.isLoading = true
    self.error = undefined
    try {
      return yield* body(load)
    } catch (e) {
      if (load.isLive()) {
        console.error(`[GraphGenomeView.${label}]`, e)
        self.error = regionTooLargeFor(e, self.walkApp)
        self.loadingInFull = undefined
      }
    } finally {
      if (load.isLive()) {
        endLoad()
      }
    }
    return undefined
  }

  // A read the labels wait for, until what it read is in place
  function* whileReading<T>(read: Promise<unknown>) {
    self.featureReadsInFlight++
    try {
      return (yield read) as T
    } finally {
      if (isAlive(self)) {
        self.featureReadsInFlight--
      }
    }
  }

  // The tracks said to have failed, each once until it reads again
  const failedTracks = new Set<string>()

  // Features over the cut. A failed read returns undefined, so an annotation
  // never fails the load, and says so by `onFailure`, or to the console alone
  // where the graph is one that ordinarily has no such file.
  function* readFeatures(
    adapterConfig: Record<string, unknown>,
    region: SubgraphRegion,
    what: string,
    signal?: AbortSignal,
    onFailure?: (e: unknown) => void,
  ) {
    try {
      return yield* whileReading<Feature[]>(
        getSession(self).rpcManager.call(
          getRpcSessionId(self),
          'CoreGetFeatures',
          // eslint-disable-next-line local/no-restricted-syntax -- several annotation reads run beside the layout, which owns the status line until they are all that is left
          { adapterConfig, regions: [region], signal },
        ),
      )
    } catch (e) {
      // a cut the next one replaced aborts its reads, which is not a failure
      if (!signal?.aborted) {
        console.warn(`[GraphGenomeView] no ${what} for this graph`, e)
        onFailure?.(e)
      }
      return undefined
    }
  }

  // Failed reads in a row of each bubble index, so a graph without one, the
  // ordinary case, is not asked again on every re-cut of a pan. A missing file
  // spends every try at once; any other error may pass, or may be a server
  // that answers a missing file without CORS
  const BUBBLE_INDEX_TRIES = 3
  const bubbleIndexFailures = new Map<string, number>()

  // The bubble index that the hosted HPRC build keeps beside its segments,
  // `<prefix>.bubbles.bed.gz`, read through the bubble adapter over the same
  // window. A graph whose source has no such file, the ordinary case for a
  // graph of one's own, keeps its derived bubbles, so a failure here is not
  // the graph's problem. A coarse cut reads none: its nodes are the
  // bubbles, and the index over its window can run to a chromosome's rows.
  function* loadBubbles(
    adapterConfig: Record<string, unknown>,
    region: SubgraphRegion,
    isLive: () => boolean,
    signal?: AbortSignal,
    foldBelowBp = 0,
  ) {
    // The track config arrives as written, so the prefix is either the
    // `uri` shorthand or the segments location it expands to.
    const prefix = bubblePrefix(adapterConfig)
    const uri = `${prefix}.bubbles.bed.gz`
    if (
      adapterTypeName(adapterConfig.type) !== 'GfaTabixAdapter' ||
      prefix === undefined ||
      (bubbleIndexFailures.get(uri) ?? 0) >= BUBBLE_INDEX_TRIES
    ) {
      return
    }
    const features = yield* readFeatures(
      {
        type: 'MinigraphBubbleAdapter',
        uri,
        baseUri: adapterConfig.baseUri,
        assemblyNameToPanSN: adapterConfig.assemblyNameToPanSN,
      },
      region,
      'bubble index',
      signal,
      e => {
        bubbleIndexFailures.set(
          uri,
          isMissingFile(e)
            ? BUBBLE_INDEX_TRIES
            : (bubbleIndexFailures.get(uri) ?? 0) + 1,
        )
      },
    )
    if (features) {
      bubbleIndexFailures.delete(uri)
    }
    if (features && isLive()) {
      self.indexBubbles = features.flatMap(f => {
        const start = f.get('start')
        const end = f.get('end')
        const longestAlleleLength = f.get('longestAlleleLength') as number
        return Math.max(end - start, longestAlleleLength) < foldBelowBp
          ? []
          : [
              {
                refName: region.refName,
                start,
                end,
                segmentCount: f.get('segmentCount') as number,
                pathCount: (f.get('pathCount') as number | undefined) ?? 0,
                inversion: f.get('inversion') as boolean,
                shortestAlleleLength: f.get('shortestAlleleLength') as number,
                longestAlleleLength,
                segments: f.get('segments') as string,
                shortestAllele: undefined,
                longestAllele: undefined,
              },
            ]
      })
    }
  }

  // A session track's features over the cut, undefined when the session has
  // no such track
  function* trackFeatures(
    trackId: string | undefined,
    region: SubgraphRegion,
    what: string,
    signal?: AbortSignal,
  ) {
    const config = trackId ? self.sessionTrack(trackId) : undefined
    if (!trackId || !config) {
      return undefined
    }
    const features = yield* readFeatures(
      trackAdapterSnapshot(config),
      region,
      what,
      signal,
      e => {
        if (!failedTracks.has(trackId)) {
          failedTracks.add(trackId)
          const session = getSession(self)
          session.notify(
            `${getTrackName(config, session)} is not drawn on the graph: it did not load (${String(e)})`,
            'warning',
          )
        }
      },
    )
    if (features) {
      failedTracks.delete(trackId)
    }
    return features
  }

  // A haplotype assembly's genes over a span of its own contig, named for
  // that contig whatever the track calls it, read once per cut
  function* haplotypeGenes(
    trackId: string,
    region: SubgraphRegion,
    signal: AbortSignal,
  ) {
    const cacheKey = `${trackId} ${region.refName}:${region.start}-${region.end}`
    let genes = walkGeneCache.get(cacheKey)
    if (!genes) {
      const features = yield* trackFeatures(
        trackId,
        region,
        'haplotype genes',
        signal,
      )
      if (!features) {
        return undefined
      }
      genes = geneModelsFrom(features).map(g => ({
        ...g,
        refName: region.refName,
      }))
      walkGeneCache.set(cacheKey, genes)
    }
    return genes
  }

  // Carriers' genes on their sites, by the site's node. One whose read failed says
  // nothing of its genes
  function* siteReads(
    reads: readonly (typeof self.siteGeneReads)[number][],
    signal: AbortSignal,
  ) {
    const fetched =
      reads.length === 0
        ? []
        : yield* whileReading<(TrackGene[] | undefined)[]>(
            Promise.all(
              reads.map(({ trackId, region }) =>
                flow(function* () {
                  return yield* haplotypeGenes(trackId, region, signal)
                })(),
              ),
            ),
          )
    const held = new Map<string, SiteGeneRead<TrackGene>[]>()
    for (const [i, { nodeId, carrier }] of reads.entries()) {
      const genes = fetched[i]
      if (genes) {
        held.set(nodeId, [
          ...(held.get(nodeId) ?? []),
          { carrier, genes: genes.map(withCoding) },
        ])
      }
    }
    return held
  }

  // The annotation tracks read over the cut: genes, which `geneFeatures`
  // makes genes of for the backbone to carry, and tandem repeat arrays, for
  // the walk rows to measure between and tile by
  const annotations = {
    genes: {
      trackId: () => self.geneTrack?.trackId,
      set: (features: Feature[] | undefined) => {
        self.geneTrackFeatures = features
      },
    },
    repeats: {
      trackId: () => self.repeatTrack?.trackId,
      set: (features: Feature[] | undefined) => {
        self.repeatArrays = features && repeatArraysFrom(features)
      },
    },
  }
  type Annotation = keyof typeof annotations

  // Lands only while the track it read is still the one chosen, so a slow
  // read cannot land over the pick that followed it
  function* loadAnnotation(
    kind: Annotation,
    region: SubgraphRegion,
    isLive: () => boolean,
    signal?: AbortSignal,
  ) {
    const { trackId, set } = annotations[kind]
    const track = trackId()
    const features = yield* trackFeatures(track, region, kind, signal)
    if (features && isLive() && trackId() === track) {
      set(features)
    }
  }

  // The annotation reads over a cut, each landing as it arrives
  function annotationReads(
    region: SubgraphRegion,
    isLive: () => boolean,
    signal: AbortSignal,
  ) {
    return (['genes', 'repeats'] as const).map(kind =>
      flow(loadAnnotation)(kind, region, isLive, signal),
    )
  }

  // One annotation read again alone, for a track change
  function* reloadAnnotation(kind: Annotation) {
    const region = self.graphRegion
    if (region) {
      annotations[kind].set(undefined)
      yield* loadAnnotation(
        kind,
        region,
        () => self.graphRegion === region,
        restartTrackRead(kind),
      )
    }
  }

  // Raises `isLoading` before any fetch, so a view waiting on a remote file
  // shows its loading state instead of the import form. Text already in
  // hand is parsed without yielding first. `region` is the window a
  // declared file was stated beside, which the parse anchors on and the
  // annotations are read over. `reads` is a GAF over the file's segments,
  // read whole as a track's unindexed one is.
  // Resolves whether the file is the one shown, though its layout may have
  // failed: not where it could not be read, or was stopped or replaced by
  // another load before it landed
  function* loadWholeGFA(
    name: string,
    source: string | ((signal: AbortSignal) => Promise<string>),
    region?: SubgraphRegion,
    reads?: FileLocation,
  ) {
    const gaf =
      reads && locationIsSet(reads)
        ? new GafFile(openLocation(reads, getEnv(self).pluginManager))
        : undefined
    const before = self.graph
    let wasStopped = () => true
    yield* runLoad('loadWholeGFA', function* ({ isLive, signal }) {
      wasStopped = () => !isLive()
      // the GAF is fetched beside the GFA, its failure said once the graph
      // asks for its reads rather than fetched again then, and stopped if
      // the GFA fails
      const gfaFailed = new AbortController()
      const prefetched =
        gaf && TUBE_MAP_MODES.has(self.chosenLayoutMode)
          ? gaf.prefetch({
              signal: AbortSignal.any([signal, gfaFailed.signal]),
            })
          : undefined
      prefetched?.catch(() => undefined)
      const text =
        typeof source === 'string'
          ? source
          : ((yield source(signal).catch((e: unknown) => {
              gfaFailed.abort()
              throw e
            })) as string)
      if (!isLive()) {
        return
      }
      // the layout chosen now, since a switch while the GFA downloads has no
      // graph to read reads onto
      wholeGaf = gaf
      const readsOf = wholeReadsOf(signal, prefetched)
      yield* parseAndLayout(
        text,
        name,
        region,
        region && (() => Promise.all(annotationReads(region, isLive, signal))),
        readsOf,
      )
    })
    return !wasStopped() && self.graph !== before
  }

  // The GAF a whole GFA was opened with, read only for a tube map, the one
  // layout drawing reads
  let wholeGaf: GafFile | undefined

  function wholeReadsOf(signal: AbortSignal, prefetched?: Promise<void>) {
    const gaf = wholeGaf
    return gaf && TUBE_MAP_MODES.has(self.chosenLayoutMode)
      ? async (graph: Graph) => {
          await prefetched
          return gaf.readsOver(new Set(graph.nodes.map(n => n.name)), {
            signal,
          })
        }
      : undefined
  }

  function abortLoad() {
    replaceLoadController()
    loadInFlight = false
    liveRequest++
    liveRequestPending = false
  }

  // The graph a layout of the current mode draws: a walk-rows cut's
  // stepless walks parsed whole once a layout that draws nodes needs them.
  // A switch between a layout that draws nodes and one that draws each walk
  // changes the cut's options, so it cuts again and folds there
  function wholeGraph() {
    const cut = self.walkCut
    const graph = self.graph
    if (cut && graph && self.chosenLayoutMode !== 'walkrows') {
      const whole = deriveGraph(
        cut,
        graph.name,
        self.graphRegion,
        self.cutFoldBelowBp,
        graph.reads !== undefined,
        true,
      )
      if (graph.reads) {
        whole.graph.reads = graph.reads
      }
      self.showFold(whole)
      self.walkCut = undefined
      self.loadedReferencePath = whole.loadedReferencePath
    }
    return self.graph
  }

  // Drops the graph and all it derived, and ends any load in flight, which
  // would otherwise land its graph afterwards
  function dropGraph() {
    abortLoad()
    wholeGaf = undefined
    self.finishMorph()
    self.morphEntering = undefined
    self.drawnBatch = EMPTY_BATCH
    self.paintedViewport = undefined
    resetCut()
    self.cutKeyOnRecord = undefined
    self.laidOutGraph = undefined
    layoutError = undefined
    self.layoutResult = undefined
    self.drawnLayoutMode = undefined
    self.walkRowSampleTable = undefined
    sampleTableKey = undefined
    self.openBubbles = []
    self.error = undefined
    self.isLoading = false
    self.loadCanceled = false
    self.loadingInFull = undefined
    self.statusMessage = ''
    self.clearPerfMetrics()
    // the next graph has nothing to do with where the user left this one
    if (self.viewportOwner === 'user') {
      self.viewportOwner = 'fit'
    }
  }

  return {
    // The signal of the load just begun, aborted once it is replaced, stopped
    // or cleared, or the pane is gone
    liveSignal() {
      return loadController.signal
    },
    // back to the import form
    stopAwaitingReads() {
      self.labelsAwaitReads = false
    },
    clearGraph() {
      dropGraph()
      self.walksWanted = []
      if (self.askedInFull.length > 0) {
        self.setUnabridged(undefined)
      }
    },
    // The user's stop before anything is drawn. The source stays, so a
    // retry can load it again.
    cancelLoad() {
      if (self.canCancelLoad) {
        dropGraph()
        self.loadCanceled = true
      }
    },
    // The user's stop, leaving whatever is drawn under it, and dropping a
    // swapped-in graph whose layout never landed
    stopLoad() {
      abortLoad()
      dropLayoutOfReplacedGraph()
      if (!self.layoutResult) {
        resetCut()
      }
      self.isLoading = false
      self.loadingInFull = undefined
      self.statusMessage = ''
      self.loadCanceled = true
    },
    beforeDestroy() {
      abortLoad()
      abortTrackReads()
    },
    loadGFA: flow(function* (text: string, name?: string) {
      yield* loadWholeGFA(name ?? 'Imported GFA', text)
    }),
    // A file the user picked, read inside the load so the form shows its
    // progress rather than sitting idle through a large read
    loadGFAFile: flow(function* (
      file: Blob,
      name: string,
      reads?: FileLocation,
    ) {
      self.setStatusMessage('Reading file')
      yield* loadWholeGFA(
        name,
        () => file.arrayBuffer().then(buf => gfaText(new Uint8Array(buf))),
        undefined,
        reads,
      )
    }),
    loadGFAFromLocation: flow(function* (
      location: FileLocation,
      region?: SubgraphRegion,
      reads?: FileLocation,
    ) {
      self.setStatusMessage('Fetching GFA')
      return yield* loadWholeGFA(
        fileName(location) || 'GFA',
        signal =>
          openLocation(location, getEnv(self).pluginManager)
            .readFile({ signal })
            .then(gfaText),
        region,
        reads,
      )
    }),
    // One cut of a region, laid out with the annotations over it. Whether
    // the region may be cut is the caller's call; overlapping cuts are
    // ordered by their signals, so the latest one lands. A cut the caller `keep`s
    // is shown again from KEPT_CUTS without a fetch or a layout, and one over
    // the node limit is not shown: the drawing on screen stays, and the cut
    // resolves true for the caller to cut the window alone.
    cutSubgraph: flow(function* (
      adapterConfig: Record<string, unknown>,
      region: SubgraphRegion,
      opts: SubgraphCutOptions = {},
      foldBelowBp?: number,
      keep?: boolean,
      // on a cut of the coarse tier, the bp a px of the view the changes
      // read from the track's events file are drawn for (withWalkEvents)
      eventsBpPerPx?: number,
    ) {
      wholeGaf = undefined
      return yield* runLoad('cutSubgraph', function* ({ isLive, signal }) {
        // reads are fetched only for a tube map, the one layout drawing
        // them, so a track naming reads cuts in any other as one without;
        // a switch into a tube map changes the cut options and cuts again
        const readsOf =
          namesReads(adapterConfig) && TUBE_MAP_MODES.has(self.chosenLayoutMode)
            ? (graph: Graph) =>
                getSession(self).rpcManager.call(
                  getRpcSessionId(self),
                  'GetGraphReads',
                  // eslint-disable-next-line local/no-restricted-syntax -- GetGraphReads renames no region and its adapters report no phase, so the pane's own 'Reading alignments' is all there is
                  {
                    adapterConfig,
                    nodeNames: graph.nodes.map(n => n.name),
                    signal,
                  },
                )
            : undefined
        // Independent remote reads, each landing as it arrives. A coarse
        // cut reads no bubble index: its nodes are the bubbles, and the
        // index over its window can run to a chromosome's rows.
        const alongside = () =>
          Promise.all([
            opts.tier === 'coarse'
              ? undefined
              : flow(loadBubbles)(
                  adapterConfig,
                  region,
                  isLive,
                  signal,
                  self.foldedBelowBp,
                ),
            ...annotationReads(region, isLive, signal),
          ])
        // A coarse cut draws the walk file's own large changes over the
        // tier, which folded them away when it was built: the events file's
        // rows over the window, read beside the cut
        const missed = { file: false }
        const eventsOf =
          opts.tier === 'coarse' &&
          eventsBpPerPx !== undefined &&
          namesEvents(adapterConfig)
            ? () =>
                getSession(self)
                  // eslint-disable-next-line local/no-restricted-syntax -- read beside the cut, whose own 'Fetching subgraph' the pane already shows; GetWalkEvents reports no phase
                  .rpcManager.call(getRpcSessionId(self), 'GetWalkEvents', {
                    adapterConfig,
                    region,
                    level:
                      walkEventBoundBp(eventsBpPerPx) >= COARSE_EVENTS_BP
                        ? 'coarse'
                        : 'all',
                    signal,
                  })
                  .then(events => {
                    lastEventsFailure = undefined
                    return events
                  })
                  .catch((e: unknown) => {
                    missed.file = true
                    if (!signal.aborted) {
                      eventsFailed(e)
                    }
                    return undefined
                  })
            : undefined
        const key = JSON.stringify([
          adapterConfig,
          region,
          opts,
          foldBelowBp,
          eventsOf ? eventsBpPerPx : undefined,
          self.referencePath,
          self.modeDrawsNodes,
          self.foldsToThreads,
        ])
        const overNodeLimit = (parsed: ParsedCut) =>
          self.modeDrawsNodes && parsed.graph.nodes.length > self.maxGraphNodes
        let cut = keep && !readsOf ? keptCuts.get(key) : undefined
        if (!cut) {
          const fetching = 'Fetching subgraph'
          self.setStatusMessage(fetching)
          let fetchMs = 0
          const fetchCut = (cutOpts: SubgraphCutOptions) => {
            const fetchStart = performance.now()
            return getSession(self)
              .rpcManager.call(getRpcSessionId(self), 'GetSubgraph', {
                adapterConfig,
                region,
                sequence: sequenceOf(region),
                opts: cutOpts,
                signal,
                // the cut itself reports nothing, but renaming its region
                // first can download the adapter's refName index
                statusCallback: status => {
                  if (isLive()) {
                    self.setStatusMessage(statusMessageText(status) ?? fetching)
                  }
                },
              })
              .finally(() => {
                fetchMs += performance.now() - fetchStart
              })
          }
          // A fold to threads of the walks on the file's own reference is
          // made in the worker, from their runs, whichever of them it reads in
          // full; where graph-fold refuses the runs, the worker cuts the
          // window so it is drawn whole with the reason, as a refused cut is.
          // The strip draws each walk of the cut, which the runs' fold drops
          const foldOpts =
            !readsOf &&
            !self.referencePath &&
            !opts.walkRows &&
            !self.stripReadsFoldedWalks &&
            foldsThreads(foldBelowBp ?? 0, self.foldsToThreads)
              ? {
                  foldBelowBp,
                  sites: self.foldSites,
                  site: self.chosenSite,
                }
              : {}
          const readCut = function* (cutOpts: SubgraphCutOptions) {
            const eventsRead = eventsOf?.()
            const fetched = (yield fetchCut({
              ...cutOpts,
              ...foldOpts,
            })) as string | WalkCut | FoldCut
            if (
              typeof fetched !== 'string' &&
              fetched.movedCopies === 'unread'
            ) {
              missed.file = true
            }
            const source =
              typeof fetched !== 'string' && 'fold' in fetched
                ? receivedFold(fetched, regionLabel(region))
                : fetched
            if (isLive() && !source) {
              throw new Error(
                'Adapter returned no GFA — region may be outside indexed data or the adapter does not implement getSubgraph',
              )
            }
            const parsed = isLive()
              ? yield* parsedCut(
                  source,
                  regionLabel(region),
                  region,
                  readsOf,
                  foldBelowBp,
                  cutOpts.haplotypes,
                  cutOpts.tier === 'coarse',
                )
              : undefined
            const events = eventsRead
              ? ((yield eventsRead) as WalkEvents | undefined)
              : undefined
            // a load begun while the events were read has the pane now
            if (!isLive()) {
              return undefined
            }
            const marked =
              parsed && events && eventsBpPerPx !== undefined
                ? {
                    ...parsed,
                    graph: withWalkEvents(parsed.graph, events, {
                      boundBp: walkEventBoundBp(eventsBpPerPx),
                      snapBp: eventsBpPerPx,
                      start: region.start,
                      end: region.end,
                    }),
                  }
                : parsed
            return marked && cutOpts.tier === 'coarse'
              ? { ...marked, coarse: true }
              : marked
          }
          cut = yield* readCut(opts)
          if (isLive()) {
            self.setFetchMs(fetchMs)
          }
        }
        const refused = keep === true && !!cut && overNodeLimit(cut)
        if (cut && !refused) {
          // a cut without the events file or the list of moved copies is read
          // again when it is next asked for
          yield* showCut(
            keep && !readsOf && !missed.file ? keepCut(key, cut) : cut,
            true,
            alongside,
          )
        }
        return refused
      })
    }),
    // A whole GFA's reads, read on a switch into a tube map for the layout
    // that follows to draw
    readWholeReads() {
      const graph = self.graph
      const { signal } = loadController
      const readsOf = wholeReadsOf(signal)
      return graph && readsOf && graph.reads === undefined
        ? flow(wholeReadsOnto)(graph, readsOf, signal)
        : undefined
    },
    // A track change re-reads that annotation alone. The graph, its layout
    // and any open bubble stay as they are.
    reloadRepeats: flow(function* () {
      yield* reloadAnnotation('repeats')
    }),
    reloadGenes: flow(function* () {
      yield* reloadAnnotation('genes')
    }),
    // The source track's samples TSV, read once per location, for walk
    // rows to group by and lifted walks to take colours from. A failed read
    // leaves the rows ungrouped, says so, and is tried again on the next cut.
    loadWalkRowSampleTable: flow(function* () {
      const location = self.walkRowSamplesTsv
      const key = location ? JSON.stringify(location) : undefined
      if (key === sampleTableKey) {
        return
      }
      sampleTableKey = key
      self.walkRowSampleTable = undefined
      if (!location) {
        return
      }
      try {
        const text = (yield openLocation(
          location,
          getEnv(self).pluginManager,
        ).readFile('utf8')) as string
        if (isAlive(self) && key === sampleTableKey) {
          self.walkRowSampleTable = parseSamplesTsv(
            text,
            undefined,
            'the samples table',
            'the walks',
          ).sources
        }
      } catch (e) {
        if (isAlive(self) && key === sampleTableKey) {
          sampleTableKey = undefined
          getSession(self).notify(
            `Walk rows cannot be grouped: the samples table did not load (${String(e)})`,
            'warning',
          )
        }
      }
    }),
    // The walk rows' genes, each row's from its haplotype's assembly. A
    // row's genes are its own contig's, so they take the row's name for
    // their contig, whatever the track calls it.
    loadWalkGenes: flow(function* () {
      const reads = self.walkGeneReads?.reads ?? []
      const key = JSON.stringify(reads)
      const graph = self.graph
      const signal = restartTrackRead('walk')
      const fetched = new Map<string, TrackGene[]>()
      if (reads.length > 0) {
        yield* whileReading(
          Promise.all(
            reads.map(({ row, trackId, region }) =>
              flow(function* () {
                const genes = yield* haplotypeGenes(trackId, region, signal)
                if (genes) {
                  fetched.set(row, genes)
                }
              })(),
            ),
          ),
        )
      }
      if (
        !signal.aborted &&
        isAlive(self) &&
        self.graph === graph &&
        JSON.stringify(self.walkGeneReads?.reads ?? []) === key
      ) {
        self.walkGeneFeatures = reads.length ? fetched : undefined
      }
    }),
    // Each loaded haplotype's genes on its own off-reference nodes, renamed
    // to those nodes' stable sequence so genePins lands them there
    loadOwnGenes: flow(function* () {
      const reads = self.ownGeneReads
      const key = JSON.stringify(reads)
      const graph = self.graph
      const signal = restartTrackRead('own')
      const fetched =
        reads.length === 0
          ? []
          : yield* whileReading<TrackGene[][]>(
              Promise.all(
                reads.map(({ stableRefName, trackId, region }) =>
                  flow(function* () {
                    const genes = yield* haplotypeGenes(trackId, region, signal)
                    return (genes ?? []).map(g => ({
                      ...g,
                      refName: stableRefName,
                    }))
                  })(),
                ),
              ),
            )
      if (
        !signal.aborted &&
        isAlive(self) &&
        self.graph === graph &&
        JSON.stringify(self.ownGeneReads) === key
      ) {
        self.ownGeneFeatures = reads.length ? fetched.flat() : undefined
      }
    }),
    // Some carriers' genes on each site off the reference, and every carrier's
    // where those do not all have the same, so that its label counts the
    // haplotypes that have each. Such a site has no names until all are read
    loadSiteGenes: flow(function* () {
      const reads = self.siteGeneReads
      const key = JSON.stringify(reads)
      const graph = self.graph
      const signal = restartTrackRead('site')
      const current = () =>
        !signal.aborted &&
        isAlive(self) &&
        self.graph === graph &&
        JSON.stringify(self.siteGeneReads) === key
      const show = (held: Map<string, SiteGeneRead<TrackGene>[]>) => {
        self.siteGeneFeatures = held.size ? held : undefined
      }
      const some = yield* siteReads(reads, signal)
      if (current()) {
        const mixed = new Set(
          [...siteGenes(some)].flatMap(([nodeId, genes]) =>
            genes.some(gene => gene.partial) ? [nodeId] : [],
          ),
        )
        const alike = new Map(
          [...some].filter(([nodeId]) => !mixed.has(nodeId)),
        )
        show(alike)
        if (mixed.size > 0) {
          const every = yield* siteReads(self.everySiteGeneRead(mixed), signal)
          if (current()) {
            show(new Map([...alike, ...every]))
          }
        }
      }
    }),
    // Open a bubble in place: it keeps its colour, the rest of the drawing
    // greys, and the bubbles inside it get labels of their own. Opening an
    // open one closes it and those inside it.
    toggleBubble(bubble: MinigraphBubble) {
      const open = self.openBubbles
      const at = open.findIndex(o => sameBubble(o, bubble))
      if (at >= 0) {
        self.openBubbles = open.slice(0, at)
        return
      }
      const names = new Set(bubbleSegmentIds(bubble))
      if (!self.graph?.nodes.some(n => names.has(n.name))) {
        getSession(self).notify(
          'None of the segments of this bubble are in the cut; widen the graph context to open it',
          'info',
        )
        return
      }
      const insides = self.openBubbleInsides
      let parent = insides.length - 1
      while (
        parent >= 0 &&
        !insides[parent]!.some(b => sameBubble(b, bubble))
      ) {
        parent--
      }
      self.openBubbles = [...open.slice(0, parent + 1), bubble]
    },
    closeBubbles() {
      if (self.openBubbles.length > 0) {
        self.openBubbles = []
      }
    },
    recomputeLayout: flow(function* () {
      const graph = wholeGraph()
      if (!graph) {
        return
      }
      self.isLoading = true
      self.setStatusMessage('Computing layout')
      try {
        yield* layoutInto(graph)
      } catch (e) {
        console.error('[GraphGenomeView.recomputeLayout]', e)
        self.error = e
      }
    }),
  }
})
