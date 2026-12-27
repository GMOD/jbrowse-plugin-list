import {
  backboneNodes,
  backboneSpan,
} from '@jbrowse/bandage-core/anchoredNodes'
import { panSNContig, panSNSample } from '@jbrowse/bandage-core/pansn'
import { featuresOnBackbone } from '@jbrowse/bandage-core/reference'
import { getSession } from '@jbrowse/core/util'
import { computed } from 'mobx'

import { readSelectedFeature } from '../../hoverSync/lgvHover'
import { isRecord } from '../../isRecord'
import {
  contributingAssemblies,
  nodeAssemblySpans,
  offReferenceContigs,
  siteCarrierSpans,
  resolveContributors,
} from '../../launchFromGraph/contributors'
import {
  paddedLocation,
  withReferenceRegion,
} from '../../launchFromGraph/launchFromGraph'
import {
  linearViewTarget,
  withRows,
} from '../../launchFromGraph/linearViewTarget'
import {
  GENE_ADAPTER_TYPES,
  annotationNoun,
  pickGeneTrack,
} from '../genes/geneFeatures'
import { isLinearHost } from '../host'
import { withGraphViews } from './graphViews'
import {
  OWN_GENE_CONTIGS,
  SITE_GENE_CARRIERS,
  SITE_GENE_SITES,
} from './paneBase'

import type { LinearHost } from '../host'
import type { Graph, GraphNode } from '@jbrowse/bandage-core/types'

const sameNames = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((name, i) => name === b[i])

export const withLaunchViews = withGraphViews
  .views(self => ({
    // The linear view this pane draws inside, when a display hosts it: x is
    // that view's window and the cut is re-made when the window leaves it.
    // A pane that is a view of its own has none.
    get host(): LinearHost | undefined {
      const view = self.containingView
      return isLinearHost(view) ? view : undefined
    },
  }))
  .views(self => ({
    // the linear view a node's "show" and "highlight" move: the host, else
    // the view a graph of its own is paired with
    get pairedViewId() {
      return self.host?.id ?? self.connectedViewId
    },
  }))
  // the paired view's highlights, on the backbone or the highlight's own
  // assembly's contigs, and the feature selected with the genes kept named
  .views(self => {
    const geneContigs = computed(
      () => [...new Set(self.genePins.map(pin => pin.gene.refName))],
      { equals: sameNames },
    )
    return {
      get highlighted() {
        const id = self.pairedViewId
        // a synteny view's rows are linear views of its own
        const view = withRows([...getSession(self).views]).find(
          v => isRecord(v) && v.id === id,
        )
        const regions = highlightRegionsOf(view)
        const { backbone, geneAssembly } = self
        const spellings = geneAssembly
          ? [geneAssembly.name, ...(geneAssembly.aliases ?? [])]
          : []
        const onBackbone =
          backbone && self.genesBindBackbone
            ? featuresOnBackbone(
                regions.filter(
                  r =>
                    r.assemblyName === undefined ||
                    spellings.includes(r.assemblyName),
                ),
                backbone,
                self.contigAliases(backbone),
              )
            : []
        const { assemblyManager } = getSession(self)
        const onContigs = regions.flatMap(
          ({ assemblyName = '', ...region }) => {
            const names = [
              assemblyName,
              ...(assemblyManager.get(assemblyName)?.aliases ?? []),
            ]
            return geneContigs
              .get()
              .filter(
                refName =>
                  names.includes(panSNSample(refName)) &&
                  panSNContig(refName) === region.refName,
              )
              .map(refName => ({ ...region, refName }))
          },
        )
        const name = readSelectedFeature(
          getSession(self).selection,
        )?.featureName
        return {
          regions: [...onBackbone, ...onContigs],
          genes: [...(name ? [name] : []), ...self.keptGeneNames],
        }
      },
    }
  })
  .views(self => ({
    // Every assembly this graph names a segment from, with the locus each one
    // contributes here. rGFA's SN tag is what makes this knowable: the graph
    // states its own contributors, so the view can offer a way out to each of
    // them without consulting an alignment.
    //
    // Gaps larger than the backbone span split a contributor's segments into
    // separate loci and the widest wins, so a sample that also contributes
    // sequence from a distant duplication is launched at the locus on screen
    // rather than at the union of the two.
    get contributingAssemblies() {
      const graph = self.graph
      const backbone = graph ? backboneNodes(graph) : []
      return graph
        ? contributingAssemblies(graph, {
            maxGap: backbone.length > 0 ? backboneSpan(backbone) : Infinity,
            walks: self.anchorPaths,
            reference: self.loadedReferencePath ?? graph.referencePath,
          })
        : []
    },
  }))
  .views(self => ({
    // A node's PanSN sample as an assembly this session can open, or
    // undefined. The graph's spelling and the assembly's need not agree:
    // HPRC writes `CHM13` where the assembly is UCSC's `hs1`. The track the
    // graph was cut from states that pairing in its `assemblyNameToPanSN`,
    // so its map is read first, then `assemblyManager`'s names and aliases.
    //
    // `has` before `get`, deliberately: `get` reports an unknown name to
    // `Core-handleUnrecognizedAssembly`, which asks every installed plugin to
    // go supply it, and this is a probe run for hundreds of haplotypes per
    // graph.
    get assemblyResolver() {
      const { assemblyManager } = getSession(self)
      const panSN = self.sourceAdapter?.assemblyNameToPanSN as
        | Record<string, string>
        | undefined
      const byPrefix = new Map(
        Object.entries(panSN ?? {}).map(([asm, prefix]) => [prefix, asm]),
      )
      const loaded = (name: string | undefined) =>
        name !== undefined && assemblyManager.has(name)
          ? (assemblyManager.get(name)?.name ?? name)
          : undefined
      return (sample: string) => loaded(byPrefix.get(sample)) ?? loaded(sample)
    },
    // Each assembly's gene track among the session's tracks, picked as the
    // backbone's is and of the backbone's kind, so a walk row reads its
    // haplotype's own TEs beside a backbone of TEs and its genes beside genes.
    // One pass over the tracks, not one per row.
    get geneTracksByAssembly() {
      const byAssembly = new Map<string, typeof self.sessionTracks>()
      for (const track of self.sessionTracks) {
        if (
          GENE_ADAPTER_TYPES.has(track.adapterType) &&
          annotationNoun(track) === self.walkRowAnnotation
        ) {
          for (const asm of track.assemblies) {
            byAssembly.set(asm, [...(byAssembly.get(asm) ?? []), track])
          }
        }
      }
      return new Map(
        [...byAssembly].flatMap(([asm, tracks]) => {
          const picked = pickGeneTrack(tracks, '')
          return picked ? [[asm, picked] as const] : []
        }),
      )
    },
  }))
  .views(self => ({
    // The contributors a view can actually be opened on: those naming an
    // assembly this session has loaded. Every strain of an E. coli pangenome
    // demo is its own assembly, so all of them resolve; an HPRC graph names
    // hundreds of haplotypes that no session loads, so only the reference
    // does.
    get launchableAssemblies() {
      return resolveContributors(
        withReferenceRegion(self.contributingAssemblies, self.graphRegion),
        self.assemblyResolver,
        self.graph,
      )
    },
    // Whether there is a linear view this graph may draw a highlight into —
    // the paired one, or the session's only one on the reference assembly.
    // Read by the node menu, which offers the item only when it would land
    // somewhere.
    get canHighlightInLinearView() {
      const region = self.axisRegion
      return (
        region !== undefined &&
        linearViewTarget({
          views: [...getSession(self).views],
          connectedViewId: self.pairedViewId,
          assemblyName: region.assemblyName,
        }) !== undefined
      )
    },
    // Where one node can be opened: on its own assembly, and on the reference
    // the graph was cut against. Both are padded to a readable window — a
    // base-level allele is a few bp, and a linear view framed on exactly that
    // shows no context at all.
    // `own` is every loaded assembly the file places the node on: its rGFA
    // location, and each walk through it, with no one picked among them.
    nodeLaunchTargets(nodeId: string) {
      const node = self.nodeById?.get(nodeId)
      const { graph, members } = node
        ? self.nodeMembers(node)
        : { graph: undefined, members: undefined }
      const region = self.axisRegion
      const span = region ? self.nodeSpan(nodeId) : undefined
      const onReference =
        region && span
          ? {
              sample: region.assemblyName,
              haplotype: undefined,
              refName: region.refName,
              ...span,
            }
          : undefined
      return {
        own:
          node && graph
            ? nodeAssemblySpans(
                graph,
                node,
                self.assemblyResolver,
                undefined,
                members,
              )
                .map(({ assemblyName, refName, start, end }) => ({
                  location: paddedLocation({
                    sample: assemblyName,
                    haplotype: undefined,
                    refName,
                    start,
                    end,
                  }),
                  assembly: assemblyName,
                }))
                .sort((a, b) =>
                  a.assembly.localeCompare(b.assembly, 'en', { numeric: true }),
                )
            : [],
        reference:
          region && onReference
            ? {
                location: paddedLocation(onReference),
                assembly: region.assemblyName,
              }
            : undefined,
        // Unpadded: a mark is of the node, the same span its hover band
        // draws. The padding above is room to read a view opened on it.
        highlight:
          region && onReference
            ? { location: onReference, assembly: region.assemblyName }
            : undefined,
      }
    },
    // The gene reads that put each loaded haplotype's own genes on its nodes
    // off the reference: its assembly's gene track over the span those nodes
    // cover, the first OWN_GENE_CONTIGS contigs of them
    get ownGeneReads() {
      const { graph } = self
      if (!graph || !self.showGenes || !self.modeDrawsNodes) {
        return []
      }
      return offReferenceContigs(
        graph,
        self.assemblyResolver,
        self.graphRegion?.assemblyName,
      )
        .flatMap(({ stableRefName, assemblyName, refName, start, end }) => {
          const track = self.geneTracksByAssembly.get(assemblyName)
          return track
            ? [
                {
                  stableRefName,
                  trackId: track.trackId,
                  region: { assemblyName, refName, start, end },
                },
              ]
            : []
        })
        .slice(0, OWN_GENE_CONTIGS)
    },
    // Each carrier of a site with a gene track on its assembly, and the track
    // and span its genes there are read from
    annotatedCarriers(graph: Graph, node: GraphNode) {
      return siteCarrierSpans(
        graph,
        node.carriers ?? [],
        self.assemblyResolver,
      ).flatMap(({ carrier, ...region }) => {
        const track = self.geneTracksByAssembly.get(region.assemblyName)
        return track
          ? [{ nodeId: node.id, carrier, trackId: track.trackId, region }]
          : []
      })
    },
  }))
  .views(self => ({
    // Whether any site off the reference, in view or not, has genes to read
    get readsSiteGenes() {
      const { graph } = self
      return (
        !!graph &&
        self.showGenes &&
        self.modeDrawsNodes &&
        graph.nodes.some(node => self.annotatedCarriers(graph, node).length > 0)
      )
    },
    // The gene reads that name the genes on each site off the reference in
    // view: SITE_GENE_CARRIERS of its carriers, spread over them, each its
    // assembly's gene track over its own sequence there
    get siteGeneReads() {
      const { graph } = self
      if (!graph || !this.readsSiteGenes) {
        return []
      }
      return graph.nodes
        .filter(node => node.carriers?.length && !self.outsideView.has(node.id))
        .toSorted(
          (a, b) =>
            b.carriers!.length - a.carriers!.length ||
            b.length - a.length ||
            (a.id < b.id ? -1 : 1),
        )
        .slice(0, SITE_GENE_SITES)
        .flatMap(node => {
          const annotated = self.annotatedCarriers(graph, node)
          const read = Math.min(SITE_GENE_CARRIERS, annotated.length)
          return Array.from(
            { length: read },
            (_, i) =>
              annotated[Math.floor(((i + 0.5) * annotated.length) / read)]!,
          )
        })
    },
    // The gene reads of every carrier of these sites
    everySiteGeneRead(nodeIds: ReadonlySet<string>) {
      const { graph } = self
      return graph
        ? graph.nodes
            .filter(node => nodeIds.has(node.id))
            .flatMap(node => self.annotatedCarriers(graph, node))
        : []
    },
    // The hovered node's own sequence on every loaded assembly but the
    // reference, for linear views of those assemblies to band: an allele off
    // the reference is a few hundred bp "instead of" on GRCh38, and here it
    // is where it actually lives on each haplotype
    get assemblyHoverHighlights() {
      const id = self.hoveredNode
      const node = id === null ? undefined : self.hoverNodeById?.get(id)
      if (!node || self.chosenHover === 'off') {
        return []
      }
      const { graph, members } = self.nodeMembers(node, self.hoverDrawing)
      return graph
        ? nodeAssemblySpans(
            graph,
            node,
            self.assemblyResolver,
            // the assembly hoverHighlight bands
            self.axisRegion?.assemblyName,
            members,
          )
        : []
    },
  }))

interface HighlightRegion {
  assemblyName?: string
  refName: string
  start: number
  end: number
  label?: string
  color?: string
}

function isRegion(value: unknown): value is HighlightRegion {
  return (
    typeof value === 'object' &&
    value !== null &&
    'refName' in value &&
    typeof value.refName === 'string' &&
    'start' in value &&
    typeof value.start === 'number' &&
    'end' in value &&
    typeof value.end === 'number' &&
    (!('label' in value) || typeof value.label === 'string') &&
    (!('color' in value) || typeof value.color === 'string')
  )
}

function highlightRegionsOf(view: unknown): HighlightRegion[] {
  const shaded =
    typeof view !== 'object' || view === null
      ? undefined
      : 'highlights' in view
        ? view.highlights
        : 'highlight' in view
          ? view.highlight
          : undefined
  return Array.isArray(shaded) ? shaded.filter(isRegion) : []
}
