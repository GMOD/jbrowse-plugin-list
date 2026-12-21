import { REFERENCE_STRIP_PX } from '@jbrowse/bandage-core/referenceStrip'
import { observer } from 'mobx-react'

import { insideNodes, unsigned } from '../bubbleLeader'
import { PaneSvgLayer } from './PaneLayer'

import type { GraphPaneModel } from '../model'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'

// A leader line from a bubble's span on the reference strip to the
// bubble in the drawing, so a bubble in a force layout can be found on the
// reference. Its span is banded in linear views by graphViewHighlights,
// through the pane's leaderHighlight; which bubble it is, see bubbleLeader.
// A pinned leader (pinnedLeaders) is drawn solid and named; the pointer's
// dashed.

const LEADER_COLOR = '#c2185b'
// from a node's centreline to the label's baseline: clear of the node's
// drawn width and of the leader's end ring
const LABEL_GAP_PX = 20

export function leaderLine(model: GraphPaneModel, bubble: MinigraphBubble) {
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
  const points = keys.flatMap(key => positions[key]!)
  if (points.length === 0) {
    return undefined
  }
  const { scaleX, scaleY, translateX, translateY } = model
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length
  let bottom = -Infinity
  for (const p of points) {
    bottom = Math.max(bottom, translateY + scaleY * p.y)
  }
  return {
    x1: frame.translateX + (frame.scale * (bubble.start + bubble.end)) / 2,
    y1: REFERENCE_STRIP_PX,
    x2: translateX + scaleX * cx,
    y2: translateY + scaleY * cy,
    // the lowest of the bubble's drawn nodes, which a label goes under
    bottom,
  }
}

const Leader = observer(function Leader({
  line,
  pinned,
  label,
}: {
  line: NonNullable<ReturnType<typeof leaderLine>>
  pinned: boolean
  label?: string
}) {
  const { x1, y1, x2, y2, bottom } = line
  return (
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
      <circle
        cx={x2}
        cy={y2}
        r={5}
        fill="none"
        stroke={LEADER_COLOR}
        strokeWidth={2}
      />
      {label ? (
        // centred under the bubble's lowest node: the line runs up from the
        // bubble to the strip, so neither it nor the bubble, nor a reference
        // the bubble sits on, crosses the name
        <text
          x={x2}
          y={Math.max(bottom, y2) + LABEL_GAP_PX}
          textAnchor="middle"
          fontSize={12}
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
}: {
  model: GraphPaneModel
}) {
  const pinned = model.pinnedLeaderBubbles.flatMap(({ pin, bubble }, i) => {
    const line = bubble ? leaderLine(model, bubble) : undefined
    return line ? [{ key: `pinned-${i}`, line, label: pin.label }] : []
  })
  const hovered = model.leaderBubble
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
      {pinned.map(({ key, line, label }) => (
        <Leader key={key} line={line} pinned label={label} />
      ))}
      {hoverLine ? <Leader line={hoverLine} pinned={false} /> : null}
    </PaneSvgLayer>
  )
})

export default BubbleLeader
