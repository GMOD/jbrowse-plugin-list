import { againstHoverText } from '@jbrowse/bandage-core/againstReference'
import { isBackbone } from '@jbrowse/bandage-core/anchoredNodes'
import {
  deletionHoverText,
  inversionHoverText,
  swapHoverText,
} from '@jbrowse/bandage-core/deletionEdges'
import {
  foldedNodeLines,
  foldedNodeTitle,
  linkEventLines,
  linkShareText,
  nodeEventLines,
  pieceGapLines,
} from '@jbrowse/bandage-core/foldedHover'
import {
  edgeHoverText,
  nodeDepthText,
  nodeEndLabel,
  nodeHoverName,
  regionLabel,
  replacedStretchText,
  skipAt,
} from '@jbrowse/bandage-core/hoverText'
import { referenceLabel } from '@jbrowse/bandage-core/reference'
import { turnedStretch } from '@jbrowse/bandage-core/turnedStretches'
import { walkEventLines } from '@jbrowse/bandage-core/walkEvents'
import { observer } from 'mobx-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { hollowHover, hollowHoverAction } from '../../hollowWalks'
import { nodeOwnLocation } from '../../launchFromGraph/contributors'
import { geneHoverLine } from '../genes/geneNameThinning'
import { TOOLTIP_INSET_PX } from '../pane/fitViews'

import type { GraphPaneModel } from '../model'
import type { chipReadoutAt } from './LabelLayer'
import type { GraphNode } from '@jbrowse/bandage-core/types'
import type { WalkEventMark } from '@jbrowse/bandage-core/walkEvents'
import type { ReactNode } from 'react'

// Bottom right of the canvas, clear of the row labels on the left edge and of
// a walk strip under the canvas. Where the legend reaches down to it, it moves
// left of the legend.
const tooltipStyle = {
  position: 'absolute' as const,
  bottom: TOOLTIP_INSET_PX,
  lineHeight: 'normal',
  background: 'rgba(0,0,0,0.75)',
  color: 'white',
  padding: '4px 8px',
  borderRadius: 4,
  fontSize: 12,
  pointerEvents: 'none' as const,
  // over the key (7), which it can open beside
  zIndex: 8,
}

type Readout = NonNullable<ReturnType<typeof chipReadoutAt>>

function labelled({ label, readout }: Readout) {
  return (
    <>
      <strong>{label}</strong> — {readout}
    </>
  )
}

// A folded node's hover, and a Bandage graph's node's, in bandage-core's
// words: its length and where it lies, the events the fold drew it for, or
// whose breakpoint it is, in the words the tube maps print beside them, how
// many haplotypes walk it and who, and where a piece of the haplotype picked
// ends or starts at it, the bp of its contig the graph lacks there
function foldedNodeTip(
  model: GraphPaneModel,
  node: GraphNode,
  genesLine: ReactNode,
) {
  const graph = model.graph
  const [head, ...lines] = graph
    ? [
        foldedNodeTitle(graph, node),
        ...nodeEventLines(graph, model.threadEvents, node.id),
        ...foldedNodeLines(graph, node),
        ...pieceGapLines(graph, model.walkLift?.walks ?? [], node.id),
        ...model.siteNameLines(node.id),
      ]
    : []
  return graph ? (
    <>
      <strong>{head}</strong>
      {lines.map(line => (
        <span key={line}>
          <br />
          {line}
        </span>
      ))}
      {genesLine}
    </>
  ) : null
}

// The changes of the walks a coarse cut draws from the track's events file
// (withWalkEvents) at the mark hovered, node or link: for each, how many
// haplotypes take it, their own sequence there, the reference it stands in
// place of and where it is read from. Links whose ends the cut draws at one
// place, a px apart or less, are one stroke, so each says its own
function walkEventTip(model: GraphPaneModel, marks: readonly WalkEventMark[]) {
  const graph = model.graph
  const region = model.graphRegion
  const reference =
    (graph && referenceLabel(graph, region)) ??
    (region ? `${region.assemblyName} ${region.refName}` : 'the reference')
  return {
    testId: 'graph-walk-event-tooltip',
    body: (
      <>
        {marks.map((mark, i) => {
          const [head, ...lines] = walkEventLines(mark, reference)
          return (
            <span key={`${mark.leavePos}-${mark.rejoinPos}-${mark.kind}`}>
              {i > 0 ? <br /> : null}
              <strong>{head}</strong>
              {lines.map(line => (
                <span key={line}>
                  <br />
                  {line}
                </span>
              ))}
            </span>
          )
        })}
      </>
    ),
  }
}

// What the pointer is on, the most specific first: a gene chip, a node, an
// edge, then a walk row or a tube
function hoverTip(
  model: GraphPaneModel,
  chip: Readout | undefined,
): { testId?: string; body: ReactNode } | undefined {
  if (chip) {
    return { testId: 'graph-chip-tooltip', body: labelled(chip) }
  }
  const node = model.hoveredNode
    ? model.hoverNodeById?.get(model.hoveredNode)
    : undefined
  if (node?.walkEvent) {
    return walkEventTip(model, [node.walkEvent])
  }
  if (node) {
    const placeholder = hollowHover(node, model.abridged)
    const hollowAction = hollowHoverAction(node, model.abridged)
    const name = nodeHoverName(model.graph, node)
    const depthText = nodeDepthText(model.graph, node)
    const merged = model.hoverDrawing?.members.get(node.id)
    const own = nodeOwnLocation(node)
    const region = model.graphRegion
    const span = model.hoveredSpan
    const graph = model.drawnGraph
    const onReference =
      region && span && !isBackbone(node)
        ? replacedStretchText(
            (graph && referenceLabel(graph, region)) ??
              `${region.assemblyName} ${region.refName}`,
            span,
          )
        : undefined
    const against =
      graph &&
      againstHoverText(
        graph,
        node.id,
        referenceLabel(graph, region) ?? undefined,
      )
    const genes = geneHoverLine(
      model.genePins,
      node.id,
      model.genesNotNamed,
      model.liftedLabels,
    )
    const genesLine = genes ? (
      <>
        <br />
        <em>{genes}</em>
      </>
    ) : null
    return placeholder
      ? {
          body: (
            <>
              {placeholder}
              {hollowAction ? (
                <>
                  <br />
                  {hollowAction}
                </>
              ) : null}
              {genesLine}
            </>
          ),
        }
      : model.graph?.threadFold ||
          (model.chosenDrawing === 'bandage' &&
            model.modeDrawsNodes &&
            model.graph?.paths?.length)
        ? { body: foldedNodeTip(model, node, genesLine) }
        : {
            body: (
              <>
                {name === undefined ? (
                  <strong>{node.length.toLocaleString()} bp</strong>
                ) : (
                  <>
                    <strong>{name}</strong>
                    {merged ? ` and ${merged.length - 1} more` : ''} —{' '}
                    {node.length.toLocaleString()} bp
                  </>
                )}
                {depthText ? `, ${depthText}` : null}
                {/* the assembly that contributed the segment, and where on it */}
                {own ? (
                  <>
                    <br />
                    {own.sample} {regionLabel(own)}
                  </>
                ) : null}
                {onReference ? (
                  <>
                    <br />
                    {onReference}
                  </>
                ) : null}
                {against ? (
                  <>
                    <br />
                    {against}
                  </>
                ) : null}
                {genesLine}
                {/* gfa-to-tabix --max-component left its component off the
              reference, so the cut holds only its ends */}
                {node.moved ? (
                  <>
                    <br />
                    End of a component too large to draw here
                  </>
                ) : null}
              </>
            ),
          }
  }
  const graph = model.graph
  const hovered = model.hoveredEdge
  const edge = hovered === null ? undefined : graph?.edges[hovered]
  if (edge?.walkEvent) {
    return walkEventTip(
      model,
      (graph?.edges ?? []).flatMap(other =>
        other.walkEvent && other.from === edge.from && other.to === edge.to
          ? [other.walkEvent]
          : [],
      ),
    )
  }
  if (graph && hovered !== null && edge) {
    const text = edgeHoverText(
      edge,
      skipAt(graph, hovered, model.deletions, model.deletionRoutes),
      id => model.nodeById?.get(id)?.name ?? id,
      (id, strand, side) => {
        const end = model.nodeById?.get(id)
        return end ? nodeEndLabel(graph, end, strand, side) : `${id}${strand}`
      },
      turnedStretch(graph, edge),
    )
    // a link that skips reference sequence says how much in the key's words,
    // under the label the tube maps print for the event a fold drew it for.
    // That label counts the event's haplotypes, as "deletion 3.7 kb, 6 of 462
    // haplotypes", so such a link gives no share of the haplotypes drawn,
    // which would count them again among another total
    const reference = referenceLabel(graph)
    const events = linkEventLines(graph, model.threadEvents, hovered)
    const share = events.length > 0 ? undefined : linkShareText(graph, edge)
    return {
      body: (
        <>
          {events.map(line => (
            <span key={line}>
              <strong>{line}</strong>
              <br />
            </span>
          ))}
          {text.swap ? (
            <>
              {swapHoverText(
                text.swap.bp,
                text.swap.other,
                text.swap.first,
                reference,
              )}
              <br />
              {text.swap.where}
            </>
          ) : text.deletion ? (
            <>
              {deletionHoverText(text.deletion.bp, reference)}
              {text.deletion.where ? (
                <>
                  <br />
                  {text.deletion.where}
                </>
              ) : null}
            </>
          ) : (
            <>
              {/* a link a fold drew across a haplotype's own sequence the
                  graph leaves out says how much of whose, ahead of its ends */}
              {text.notInGraph?.map(line => (
                <span key={line}>
                  {line}
                  <br />
                </span>
              ))}
              {text.inversion ? (
                <>
                  {inversionHoverText(text.inversion.bp, reference)}
                  {text.inversion.where ? (
                    <>
                      <br />
                      {text.inversion.where}
                    </>
                  ) : null}
                </>
              ) : (
                <>Edge: {text.ends}</>
              )}
            </>
          )}
          {share ? (
            <>
              <br />
              {share}
            </>
          ) : null}
        </>
      ),
    }
  }
  const walkRow = model.hoveredWalkRowText
  if (walkRow) {
    return { testId: 'graph-walk-row-tooltip', body: labelled(walkRow) }
  }
  const tube = model.hoveredTubeText
  return tube
    ? { testId: 'graph-tube-tooltip', body: labelled(tube) }
    : undefined
}

const HoverTooltip = observer(function HoverTooltip({
  model,
  chip,
}: {
  model: GraphPaneModel
  chip: Readout | undefined
}) {
  const tip = hoverTip(model, chip)
  const ref = useRef<HTMLDivElement>(null)
  const [left, setLeft] = useState(false)
  const right = model.tooltipRightPx
  const node = model.hoveredNodeScreenBox
  // Measured before paint, as it would stand in the corner: where it would
  // cover the node it tells of, it stands in the other corner
  useLayoutEffect(() => {
    const el = ref.current
    const x1 = model.paneWidth - right
    setLeft(
      !!el &&
        !!node &&
        node.x1 >= x1 - el.offsetWidth &&
        node.x0 <= x1 &&
        node.y1 >= el.offsetTop,
    )
  }, [model.paneWidth, right, node])
  return tip ? (
    <div
      ref={ref}
      style={{
        ...tooltipStyle,
        ...(left ? { left: TOOLTIP_INSET_PX } : { right }),
      }}
      data-testid={tip.testId}
    >
      {tip.body}
    </div>
  ) : null
})

export default HoverTooltip
