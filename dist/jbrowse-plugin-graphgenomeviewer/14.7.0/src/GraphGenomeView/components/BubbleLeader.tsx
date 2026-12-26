import { boxAt } from '@jbrowse/bandage-core/overlayLabels'
import { observer } from 'mobx-react'

import { insideNodes, leaderEnd, unsigned } from '../bubbleLeader'
import { PaneSvgLayer } from './PaneLayer'

import type { GraphPaneModel } from '../model'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { Box } from '@jbrowse/bandage-core/overlayLabels'

// A leader line from a bubble's span on the reference strip to the
// bubble in the drawing, so a bubble in a force layout can be found on the
// reference. Its span is banded in linear views by graphViewHighlights,
// through the pane's leaderHighlight; which bubble it is, see bubbleLeader.
// A pinned leader (pinnedLeaders) is drawn solid and named; the pointer's
// dashed.

const LEADER_COLOR = '#c2185b'
// the dot the leader ends in at the bubble's edge
const END_DOT_PX = 6
// a pinned leader's name, and from the bubble's drawn foot to its baseline
const LABEL_FONT_PX = 12
const LABEL_GAP_PX = 14
// a pinned leader's name as wide as its text at LABEL_FONT_PX, bold, about
const labelWidthPx = (text: string) => text.length * 7.5 + 4

// The names on the drawing a leader keeps off where it can: the coordinate
// ticks', the genes' and the loops', once the labels are placed
function namedBoxes(model: GraphPaneModel): Box[] {
  const { genes, loopNames, referenceTicks } = model.overlayLabels
  return [
    ...(referenceTicks ?? []).map(t => t.box),
    ...genes.map(g => boxAt(g.x, g.y, g.w)),
    ...loopNames.map(l => boxAt(l.x, l.y, l.w)),
  ]
}

// a pinned leader's name, centred under its bubble's drawn bounds
function labelBox(bounds: Box, text: string): Box {
  const x = (bounds.x0 + bounds.x1) / 2
  const y = bounds.y1 + LABEL_GAP_PX
  const w = labelWidthPx(text)
  return { x0: x - w / 2, x1: x + w / 2, y0: y - LABEL_FONT_PX, y1: y + 3 }
}

export function leaderLine(
  model: GraphPaneModel,
  bubble: MinigraphBubble,
  label?: string,
) {
  const frame = model.hostBpFrame
  const positions = model.layoutResult?.nodePositions
  if (!frame || !positions) {
    return undefined
  }
  const { inside, ends } = insideNodes(bubble)
  // the drawn nodes by unsigned id, a node drawn once per strand under both
  const byId = new Map<string, string[]>()
  for (const key of Object.keys(positions)) {
    if (!model.folded.has(key)) {
      byId.set(unsigned(key), [...(byId.get(unsigned(key)) ?? []), key])
    }
  }
  const drawn = (ids: string[]) => ids.flatMap(id => byId.get(id) ?? [])
  // a deletion has no node of its own: its flanks, where its edge runs
  const keys = drawn(inside).length > 0 ? drawn(inside) : drawn(ends)
  const { scaleX, scaleY, translateX, translateY, nodeInk } = model
  // the bubble's drawn bounds on screen: its nodes' lines and their ink
  const bounds = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  for (const key of keys) {
    const half = nodeInk?.halfWidthPx(key) ?? 0
    for (const p of positions[key]!) {
      const x = translateX + scaleX * p.x
      const y = translateY + scaleY * p.y
      bounds.x0 = Math.min(bounds.x0, x - half)
      bounds.x1 = Math.max(bounds.x1, x + half)
      bounds.y0 = Math.min(bounds.y0, y - half)
      bounds.y1 = Math.max(bounds.y1, y + half)
    }
  }
  if (bounds.x0 > bounds.x1) {
    return undefined
  }
  const from = {
    x: frame.translateX + (frame.scale * (bubble.start + bubble.end)) / 2,
    y: model.referenceStripPx,
  }
  // the leader keeps off the names placed on the drawing and its own
  const named = label ? labelBox(bounds, label) : undefined
  const avoid = [
    ...(model.labelFrameSettled ? namedBoxes(model) : []),
    ...(named ? [named] : []),
  ]
  const end = leaderEnd(from, bounds, avoid)
  return { x1: from.x, y1: from.y, x2: end.x, y2: end.y, bounds }
}

const Leader = observer(function Leader({
  line,
  pinned,
  label,
  drawLine = true,
}: {
  line: NonNullable<ReturnType<typeof leaderLine>>
  pinned: boolean
  label?: string
  drawLine?: boolean
}) {
  const { x1, y1, x2, y2, bounds } = line
  return (
    <>
      {drawLine ? (
        <>
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={LEADER_COLOR}
            strokeWidth={2}
            strokeDasharray={pinned ? undefined : '5 3'}
          />
          <circle cx={x1} cy={y1} r={4} fill={LEADER_COLOR} />
          <circle cx={x2} cy={y2} r={END_DOT_PX / 2} fill={LEADER_COLOR} />
        </>
      ) : null}
      {label ? (
        // centred under the bubble's drawn bounds: the line ends at the
        // bubble's edge nearest the strip, so neither it nor the bubble, nor
        // a reference the bubble sits on, crosses the name
        <text
          x={(bounds.x0 + bounds.x1) / 2}
          y={bounds.y1 + LABEL_GAP_PX}
          textAnchor="middle"
          fontSize={LABEL_FONT_PX}
          fontWeight={600}
          fill={LEADER_COLOR}
          stroke="#fff"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {label}
        </text>
      ) : null}
    </>
  )
})

const BubbleLeader = observer(function BubbleLeader({
  model,
  pinnedOnly = false,
}: {
  model: GraphPaneModel
  // an export leaves out the pointer's leader, as it does every hover
  pinnedOnly?: boolean
}) {
  const pinned = model.pinnedLeaderBubbles.flatMap(({ pin, bubble }, i) => {
    const line = bubble ? leaderLine(model, bubble, pin.label) : undefined
    return line
      ? [{ key: `pinned-${i}`, line, label: pin.label, drawLine: pin.line }]
      : []
  })
  const hovered = pinnedOnly ? undefined : model.leaderBubble
  const hoverLine = hovered ? leaderLine(model, hovered) : undefined
  if (pinned.length === 0 && !hoverLine) {
    return null
  }
  return (
    <PaneSvgLayer
      model={model}
      // under the key and the layout buttons (legendStackStyle), so a line
      // run up past them leaves them readable; over the reference strip
      zIndex={6}
      overflow="visible"
      testId="graph-bubble-leader"
    >
      {pinned.map(({ key, line, label, drawLine }) => (
        <Leader
          key={key}
          line={line}
          pinned
          label={label}
          drawLine={drawLine !== false}
        />
      ))}
      {hoverLine ? <Leader line={hoverLine} pinned={false} /> : null}
    </PaneSvgLayer>
  )
})

export default BubbleLeader
