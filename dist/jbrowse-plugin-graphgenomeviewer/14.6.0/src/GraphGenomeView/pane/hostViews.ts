import { layoutModeByValue } from '@jbrowse/bandage-core/layoutModes'
import { stripReferenceLabel } from '@jbrowse/bandage-core/reference'
import {
  referenceStripBlocks,
  referenceStripPx,
  referenceStripZonePx,
  stripBlockAt,
  stripFadedShown,
  stripLabels,
  stripLines,
  stripRows,
} from '@jbrowse/bandage-core/referenceStrip'
import { LIFT_BACKDROP_CSS } from '@jbrowse/bandage-core/renderer/GeometryBuilder'
import { referenceBoxes } from '@jbrowse/bandage-core/tubeMap/axis'
import { deviationMarks } from '@jbrowse/bandage-core/tubeMap/deviations'
import { tubeMapPicture } from '@jbrowse/bandage-core/tubeMap/draw'
import { tubeMapGenes } from '@jbrowse/bandage-core/tubeMap/genes'

import {
  askedChips,
  hollowByHaplotype,
  hollowLabel,
  missedNote,
  readsNamed,
  unmatchedNote,
  unreadError,
} from '../../hollowWalks'
import { highlightMarks, highlightPaths } from '../highlightSpans'
import { hostBlocks, hostFrame, hostRegionOf, hostReversed } from '../host'
import { dependOn } from './paneBase'
import { withWalkRowViews } from './walkRowViews'

import type { WalkApp } from '../../hollowWalks'

export const withHostViews = withWalkRowViews
  .views(self => ({
    // Whether the drawing's x is reference bp a host can place. Walk rows
    // put the backbone at its bp too, but their bars are lengths, so the
    // mode's `cutMargins` is what says the drawing is a picture.
    get xIsReferenceBp() {
      return (
        self.layoutResult?.referenceAxis === true &&
        layoutModeByValue(self.drawnLayoutMode ?? self.chosenLayoutMode)
          .cutMargins
      )
    },
  }))
  .views(self => ({
    // Whether the host places x. Only a layout whose x is reference bp can
    // take the window's transform; force, ordered and walk rows draw in
    // their own coordinates inside the track.
    get hostPlacesX() {
      const { host, axisRegion: region } = self
      return (
        host !== undefined &&
        host.initialized &&
        region !== undefined &&
        self.xIsReferenceBp &&
        !hostBlocks(host).some(b => b.refName === region.refName && b.reversed)
      )
    },
  }))
  .views(self => ({
    // A drawing whose x the host places is on the ruler's bp and runs the
    // track's whole width, so a column would lie over its right end, and one
    // that narrowed it would put it off the tracks above. The key a column
    // would hold floats over its foot instead (keyAtFoot)
    get legendPlacement() {
      const placement = self.paneLegendPlacement
      return placement === 'column' && self.hostPlacesX ? 'corner' : placement
    },
  }))
  .views(self => ({
    // Whether the linear view shows the cut's sequence right to left, which a
    // force drawing is mirrored to follow
    get hostReversed() {
      const { host, graphRegion } = self
      return !!host && !!graphRegion && hostReversed(host, graphRegion)
    },
    // In a linear view of several regions, the one the graph is drawn for
    get hostRegion() {
      const { host } = self
      return host?.initialized ? hostRegionOf(host) : undefined
    },
  }))
  .views(self => ({
    get highlightMarks() {
      const { graph } = self
      const { regions } = self.highlighted
      return graph && regions.length > 0 && self.drawsNodes && !self.hostPlacesX
        ? highlightMarks(graph, regions)
        : []
    },
  }))
  .views(self => ({
    get highlightSpans() {
      const marks = self.highlightMarks
      const positions =
        marks.length > 0 ? self.layoutResult?.nodePositions : undefined
      if (positions) {
        dependOn(self.positionsVersion)
      }
      return positions ? highlightPaths(marks, positions, self.notDrawn) : []
    },
  }))
  .views(self => ({
    // The linear view's bp to screen x over the cut, read off its live
    // blocks so it follows every frame of a pan
    get hostBpFrame() {
      const { host, axisRegion } = self
      return host?.initialized && axisRegion
        ? hostFrame(host, axisRegion)
        : undefined
    },
  }))
  .views(self => ({
    get hostFrame() {
      return self.hostPlacesX ? self.hostBpFrame : undefined
    },
    get tubeMapPicture() {
      const drawing = self.layoutResult?.tubeMap
      return drawing ? tubeMapPicture(drawing) : undefined
    },
    get tubeMapReference() {
      const drawing = self.layoutResult?.tubeMap
      return drawing ? referenceBoxes(drawing) : undefined
    },
    // the folded variants, as ticks on the tubes of the walks carrying them
    get tubeMapDeviations() {
      const drawing = self.layoutResult?.tubeMap
      return drawing?.fold
        ? deviationMarks(drawing, drawing.fold.deviations)
        : []
    },
    // the reference boxes a linear view's connectors tie to its bp, which
    // the reference axis already puts under that bp
    get tubeMapConnectedBoxes() {
      const reference = this.tubeMapReference
      const { layoutResult } = self
      return reference &&
        !layoutResult?.referenceAxis &&
        !layoutResult?.tubeMapPanels
        ? [...reference.values()].flat()
        : undefined
    },
  }))
  .views(self => ({
    // A linear view has the genes in a track of their own, at their bp
    get tubeMapGenes() {
      const reference = self.tubeMapReference
      return self.showGenes &&
        !self.host &&
        reference &&
        self.backboneGenes &&
        !self.layoutResult?.tubeMapPanels
        ? tubeMapGenes(reference, self.backboneGenes)
        : []
    },
    // A drawing of nodes in its own coordinates inside a linear view, whose
    // reference segments the strip can put back at their bp
    get referenceStripApplies() {
      return (
        !!self.host?.initialized &&
        !!self.layoutResult &&
        self.drawsNodes &&
        !self.hostPlacesX &&
        !self.facetPanels
      )
    },
  }))
  .views(self => ({
    // greyed outside an open bubble, as the drawing is
    get referenceStripBlocks() {
      const { graph, resolvedSpec } = self
      if (
        !self.showReferenceStrip ||
        !self.referenceStripApplies ||
        !graph ||
        !resolvedSpec
      ) {
        return []
      }
      const blocks = referenceStripBlocks(graph, {
        spec: resolvedSpec,
        walks: self.walkLift?.walks,
      })
      const focus = self.walkLift ? undefined : self.openBubbleFocus
      return focus
        ? blocks.map(({ pieces, ...b }) =>
            focus.nodeIds.has(b.node)
              ? { ...b, ...(pieces ? { pieces } : {}) }
              : { ...b, colors: [LIFT_BACKDROP_CSS], faded: true },
          )
        : blocks
    },
  }))
  .views(self => ({
    get referenceStripShown() {
      return (
        self.referenceStripBlocks.length > 0 && self.hostBpFrame !== undefined
      )
    },
    // Whether grey shows in the window, so the key names it only then
    get referenceStripFaded() {
      const frame = self.hostBpFrame
      return (
        frame !== undefined &&
        stripFadedShown(self.referenceStripBlocks, frame, self.paneWidth)
      )
    },
  }))
  .views(self => ({
    // what the legend says of a view of several regions, whose other rulers
    // the drawing lies under too
    get regionNote() {
      const region = self.hostRegion
      return region && `Graph covers only ${region.label}`
    },
    // The lit span on the strip: the hovered node's while hover lights
    // nodes, the hovered bubble's, or the selected node's
    get referenceStripLit() {
      const bubble = self.hoveredNode === null ? self.hoveredBubble : null
      const nodeId = self.litNode ?? self.selectedNode
      const span =
        bubble && !bubble.offReference
          ? { start: bubble.start, end: bubble.end }
          : nodeId === null
            ? undefined
            : self.nodeSpan(nodeId)
      return self.referenceStripShown ? span : undefined
    },
    // The node whose span the strip outlines, which the graph outlines in the
    // same ink, unless the drawing folded it
    get referenceStripNode() {
      const bubble = self.hoveredNode === null ? self.hoveredBubble : null
      const nodeId = self.litNode ?? self.selectedNode
      return this.referenceStripLit &&
        !(bubble && !bubble.offReference) &&
        nodeId !== null &&
        !self.folded.has(nodeId)
        ? nodeId
        : null
    },
    // under threads.mark 'line', each lifted walk's label, or its sample,
    // written at the left end of its line on the strip
    get referenceStripLabels() {
      return stripLabels(self.walkLift?.walks)
    },
    // under threads.mark 'line', what the reference's band is labelled at
    // its left end: labels.reference's value, else the backbone's sample
    get referenceStripReferenceLabel() {
      const graph = self.drawnGraph
      return graph
        ? stripReferenceLabel(
            graph,
            self.graphRegion,
            self.fullSpec.labels?.reference,
          )
        : undefined
    },
    referenceStripNodeAt(sx: number, sy: number) {
      const frame = self.hostBpFrame
      const region = self.hostRegion
      return self.referenceStripShown &&
        frame &&
        (!region || (sx >= region.x0 && sx <= region.x1))
        ? stripBlockAt(self.referenceStripBlocks, frame, sx, sy)
        : undefined
    },
    // the strip's height: 12 px, or 8 px a lifted walk where several are,
    // each walk's row staggered; under threads.mark 'line' the 12 px band
    // and an 11 px row a lifted walk under it, its line and its label
    get referenceStripPx() {
      const blocks = self.referenceStripBlocks
      return referenceStripPx(stripRows(blocks), { lines: stripLines(blocks) })
    },
    // the strip, and the gap under it. The fit reserves the zone of a strip
    // of one row (layoutFit), which a layout is cached by, so lifting walks
    // does not lay the graph out again: two walks' 16 px strip takes half the
    // gap, and three or more cut the drawing's top at the strip's foot
    // (drawingCut)
    get referenceStripZonePx() {
      const blocks = self.referenceStripBlocks
      return self.referenceStripShown
        ? referenceStripZonePx(stripRows(blocks), {
            lines: stripLines(blocks),
          })
        : 0
    },
  }))
  .views(self => ({
    // Whose advice a missed walk's notice gives: zooming a hosting linear
    // view cuts again, and a view of its own draws the one region it opened
    get walkApp(): WalkApp {
      return self.host ? 'plugin' : 'panbandage'
    },
    get hollowHaplotypes() {
      return hollowByHaplotype(self.abridged)
    },
  }))
  .views(self => ({
    // the haplotype a walk left hollow belongs to, as a Load names it
    hollowHaplotype(walk: string) {
      const haplotype = hollowLabel(walk)
      return self.hollowHaplotypes.find(held => held.haplotype === haplotype)
    },
    unreadError(walk: string) {
      return unreadError(self.abridged, walk)
    },
    get missedNote() {
      return missedNote(self.abridged, self.walkApp)
    },
    get unmatchedNote() {
      return unmatchedNote(self.unabridged, self.abridged)
    },
    // whether a cut has said which walks it left hollow
    get hollowKnown() {
      return self.abridged !== undefined
    },
    // Whether the spec reads a haplotype in full, by its own name or its
    // sample's or with every other
    readsInFull(haplotype: string) {
      return readsNamed(self.unabridged, haplotype)
    },
    get askedInFullChips() {
      return askedChips(self.unabridged, self.abridged)
    },
  }))
