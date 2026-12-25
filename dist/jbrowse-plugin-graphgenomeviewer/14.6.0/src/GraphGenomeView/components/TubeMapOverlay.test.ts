import { paintTubeMap } from './TubeMapOverlay'

const picture = {
  bounds: { minX: 0, maxX: 400, minY: 0, maxY: 15 },
  layers: [],
  nodes: [],
  mismatches: [],
}
const frame = { x: (v: number) => v, y: (v: number) => v, yScale: 1 }
// the tick a folded variant puts where the box's length goes
const deviations = [{ x0: 12, x1: 13, y: 0, height: 15 }]
// a 2 kb box drawn 5 px wide, its length beside it, by 10 kb of reference
const box = {
  name: 'a',
  order: 0,
  x: 0,
  y: 0,
  pixelWidth: 5,
  contentHeight: 15,
}
const result = {
  tubeMap: {
    columns: [],
    graph: {
      nodes: [
        { id: 'a', length: 2000 },
        {
          id: 'ref',
          length: 10_000,
          stable: { refName: 'chr1', start: 0, rank: 0 },
        },
      ],
    },
    layout: {
      nodes: [box, { ...box, name: 'ref', x: 40, pixelWidth: 360 }],
    },
  },
}
const model = {
  paneWidth: 400,
  canvasHeight: 100,
  tubeMapPicture: picture,
  tubeMapFrame: frame,
  tubeMapDeviations: deviations,
  tubeMapGenes: [],
  tubeMapConnectors: [],
  connectorZoneBottom: 0,
  layoutResult: result,
}
const panel = {
  picture,
  frame,
  deviations,
  panel: { result },
  label: 'HG002',
  titleTop: 0,
  bottom: 40,
}

test.each([
  ['one map', model, ['tick', 'edge of 2 kb', '2 kb']],
  [
    'a panel',
    { ...model, tubeMapPanelViews: [panel] },
    ['tick', 'edge of 2 kb', '2 kb', 'HG002'],
  ],
])(
  "in %s a folded variant's tick goes under a length and its white edge, never through it",
  (_, drawing, expected) => {
    const drawn: string[] = []
    const record: Record<string, (text: string) => void> = {
      rect: () => drawn.push('tick'),
      strokeText: text => drawn.push(`edge of ${text}`),
      fillText: text => drawn.push(text),
    }
    const ctx = new Proxy(
      {},
      {
        get: (_target, key) =>
          key === 'measureText'
            ? (text: string) => ({ width: 6 * text.length })
            : (record[String(key)] ?? (() => {})),
        set: () => true,
      },
    ) as CanvasRenderingContext2D
    paintTubeMap(ctx, drawing as never, { highlightNode: null })
    expect(drawn).toEqual(expected)
  },
)
