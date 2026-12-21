import { graphViewHighlights } from './graphViewHighlights'

const HIGHLIGHT = {
  refName: 'chr6',
  start: 32_500_000,
  end: 32_501_000,
  assemblyName: 'hg38',
}

function graphView(props: Record<string, unknown>) {
  return { id: 'graph1', type: 'GraphGenomeView', ...props }
}

test('a graph view launched from this linear view contributes its highlight', () => {
  expect(
    graphViewHighlights(
      [graphView({ connectedViewId: 'lgv1', hoverHighlight: HIGHLIGHT })],
      'lgv1',
    ),
  ).toEqual([{ key: 'graph1', region: HIGHLIGHT }])
})

const linearView = (id: string) => ({ id, type: 'LinearGenomeView' })

test("a graph display inside this linear view's own track contributes its highlight", () => {
  const view = {
    ...linearView('lgv1'),
    tracks: [
      {
        displays: [
          {
            id: 'display1',
            type: 'LinearGraphDisplay',
            hoverHighlight: HIGHLIGHT,
          },
        ],
      },
    ],
  }
  expect(graphViewHighlights([view], 'lgv1')).toEqual([
    { key: 'display1', region: HIGHLIGHT },
  ])
  expect(graphViewHighlights([view], 'lgv2')).toEqual([])
})

// A synteny view's panel is a linear view nested in it, and the synteny launch
// puts the graph track in one
test('a graph display in a synteny panel draws its band in that panel', () => {
  const panel = {
    ...linearView('row1'),
    tracks: [
      {
        displays: [
          {
            id: 'display1',
            type: 'LinearGraphDisplay',
            hoverHighlight: HIGHLIGHT,
          },
        ],
      },
    ],
  }
  const synteny = { id: 'lsv1', type: 'LinearSyntenyView', views: [panel] }
  expect(graphViewHighlights([synteny], 'row1')).toEqual([
    { key: 'display1', region: HIGHLIGHT },
  ])
})

test('a graph view launched from a different linear view is ignored', () => {
  expect(
    graphViewHighlights(
      [
        linearView('lgv2'),
        graphView({ connectedViewId: 'lgv2', hoverHighlight: HIGHLIGHT }),
      ],
      'lgv1',
    ),
  ).toEqual([])
})

// The view it was launched from has been closed. Held to that id the graph
// matched no view at all, and its hover drew nowhere for the rest of the
// session, the view it next opened included.
test('a graph view whose linear view is gone broadcasts like an unpaired one', () => {
  expect(
    graphViewHighlights(
      [
        linearView('lgv1'),
        graphView({ connectedViewId: 'closed', hoverHighlight: HIGHLIGHT }),
      ],
      'lgv1',
    ),
  ).toHaveLength(1)
})

test('a linear view that is a row of a synteny view still counts as there', () => {
  expect(
    graphViewHighlights(
      [
        { id: 'syn', type: 'LinearSyntenyView', views: [linearView('row2')] },
        graphView({ connectedViewId: 'row2', hoverHighlight: HIGHLIGHT }),
      ],
      'lgv1',
    ),
  ).toEqual([])
})

// A hand-written session snapshot (the docs figures build one) carries
// loadedRegion but no connectedViewId. Drawing nothing there would make the
// feature look broken, so an unpaired graph view broadcasts.
test('a graph view with no connection broadcasts to any linear view', () => {
  expect(
    graphViewHighlights([graphView({ hoverHighlight: HIGHLIGHT })], 'lgv1'),
  ).toHaveLength(1)
})

test('nothing hovered means nothing to draw', () => {
  expect(
    graphViewHighlights([graphView({ connectedViewId: 'lgv1' })], 'lgv1'),
  ).toEqual([])
})

test('other view types never contribute', () => {
  expect(
    graphViewHighlights(
      [{ id: 'lgv2', type: 'LinearGenomeView', hoverHighlight: HIGHLIGHT }],
      'lgv1',
    ),
  ).toEqual([])
})

test('an incomplete highlight is skipped rather than drawn at NaN', () => {
  expect(
    graphViewHighlights(
      [graphView({ hoverHighlight: { refName: 'chr6', start: 1 } })],
      'lgv1',
    ),
  ).toEqual([])
})

test('several connected graph views each contribute a highlight', () => {
  const views = [
    { id: 'a', type: 'GraphGenomeView', hoverHighlight: HIGHLIGHT },
    { id: 'b', type: 'GraphGenomeView', hoverHighlight: HIGHLIGHT },
  ]
  expect(graphViewHighlights(views, 'lgv1').map(h => h.key)).toEqual(['a', 'b'])
})

// A graph launched from a synteny row pairs with the row's id. Graph views are
// always top-level, so the row asking with its own id needs no walk into the
// stack view's views[].
test('a graph view paired with a row of a stack view draws on that row', () => {
  const row = { id: 'row1', type: 'LinearGenomeView' }
  const views = [
    { id: 'synteny1', type: 'LinearSyntenyView', views: [row] },
    graphView({ connectedViewId: 'row1', hoverHighlight: HIGHLIGHT }),
  ]
  expect(graphViewHighlights(views, 'row1')).toEqual([
    { key: 'graph1', region: HIGHLIGHT },
  ])
  expect(graphViewHighlights(views, 'synteny1')).toEqual([])
})

// The other half of the same guard `hoverInRegion` applies on the way in.
// `getHighlightCoords` canonicalizes a refName against the region's own
// assembly and then lays it out against the drawing view's displayed regions,
// never asking whether the two are the same assembly — so a band handed to the
// wrong view is drawn, at somebody else's coordinates.
//
// An unpaired graph broadcasts by the rule above, and a synteny stack's rows
// are LGVs on different assemblies. The five E. coli strains each hold one
// refName `chr`, so a K12 cut painted its interval across every row.
describe("the drawing view has to be on the highlight's assembly", () => {
  const unpaired = [graphView({ hoverHighlight: HIGHLIGHT })]

  test('a view showing that assembly draws the band', () => {
    expect(graphViewHighlights(unpaired, 'lgv1', ['hg38'])).toHaveLength(1)
  })

  test('a row of the stack on another assembly draws nothing', () => {
    expect(graphViewHighlights(unpaired, 'lgv1', ['HG002#1'])).toEqual([])
  })

  test('a view holding several assemblies draws it if any of them matches', () => {
    expect(
      graphViewHighlights(unpaired, 'lgv1', ['HG002#1', 'hg38']),
    ).toHaveLength(1)
  })

  // Both fallbacks: a caller that does not state the view's assemblies, and a
  // highlight that states none of its own. Either way this is the behaviour
  // every existing snapshot already has.
  test('an unstated assembly on either side broadcasts as before', () => {
    expect(graphViewHighlights(unpaired, 'lgv1')).toHaveLength(1)
    const noAssembly = [
      graphView({
        hoverHighlight: { ...HIGHLIGHT, assemblyName: undefined },
      }),
    ]
    expect(graphViewHighlights(noAssembly, 'lgv1', ['Sakai'])).toHaveLength(1)
  })
})

describe("a hovered node's span on a haplotype's own assembly", () => {
  const onHap = {
    refName: 'CM094351.1',
    start: 1200,
    end: 1500,
    assemblyName: 'HG002.1',
  }

  // the stack's rows and a view opened beside are not the graph's pair
  test('draws in a view of that assembly, paired or not', () => {
    const views = [
      graphView({
        connectedViewId: 'lgv-ref',
        assemblyHoverHighlights: [onHap],
      }),
      linearView('lgv-ref'),
      linearView('lgv-hap'),
    ]
    expect(graphViewHighlights(views, 'lgv-hap', ['HG002.1'])).toEqual([
      { key: 'graph1-0', region: onHap },
    ])
  })

  test('draws nowhere else, nor where the view states no assemblies', () => {
    const views = [graphView({ assemblyHoverHighlights: [onHap] })]
    expect(graphViewHighlights(views, 'lgv1', ['hg38'])).toEqual([])
    expect(graphViewHighlights(views, 'lgv1')).toEqual([])
  })

  test("comes from a graph track's display too", () => {
    const views = [
      {
        ...linearView('lgv-ref'),
        tracks: [
          {
            displays: [
              {
                id: 'display1',
                type: 'LinearGraphDisplay',
                assemblyHoverHighlights: [onHap],
              },
            ],
          },
        ],
      },
      linearView('lgv-hap'),
    ]
    expect(graphViewHighlights(views, 'lgv-hap', ['HG002.1'])).toEqual([
      { key: 'display1-0', region: onHap },
    ])
  })
})

// A graph track's leader band reaches a view beside it on the same
// assembly (a genotype view), replaces the track's own hover band, and goes
// nowhere else
test("a graph track's leader band goes to every view of its assembly, in place of its hover band", () => {
  const LEADER = { ...HIGHLIGHT, start: 32_500_400, end: 32_500_400 }
  const viewA = {
    ...linearView('lgvA'),
    tracks: [
      {
        displays: [
          {
            id: 'display1',
            type: 'LinearGraphDisplay',
            hoverHighlight: HIGHLIGHT,
            leaderHighlight: LEADER,
          },
        ],
      },
    ],
  }
  const views = [viewA, linearView('lgvB')]
  const leader = { key: 'display1-leader', region: LEADER, kind: 'leader' }
  expect(graphViewHighlights(views, 'lgvA', ['hg38'])).toEqual([leader])
  expect(graphViewHighlights(views, 'lgvB', ['hg38'])).toEqual([leader])
  expect(graphViewHighlights(views, 'lgvB', ['mm39'])).toEqual([])
})

test('pinned leaders reach every view of their assembly, each keyed and named, beside the hover band', () => {
  const PIN1 = {
    ...HIGHLIGHT,
    start: 32_500_100,
    end: 32_500_153,
    label: 'DEL 53 bp',
  }
  const PIN2 = { ...HIGHLIGHT, start: 32_500_700, end: 32_500_700 }
  const viewA = {
    ...linearView('lgvA'),
    tracks: [
      {
        displays: [
          {
            id: 'display1',
            type: 'LinearGraphDisplay',
            hoverHighlight: HIGHLIGHT,
            pinnedHighlights: [PIN1, PIN2],
          },
        ],
      },
    ],
  }
  const views = [viewA, linearView('lgvB')]
  const { label, ...region1 } = PIN1
  const pinned = [
    { key: 'display1-pinned-0', region: region1, kind: 'pinned', label },
    { key: 'display1-pinned-1', region: PIN2, kind: 'pinned' },
  ]
  // the hover band stays: only a hover or selection leader replaces it; and
  // the graph's own view has the line to the span, not the outlines
  expect(graphViewHighlights(views, 'lgvA', ['hg38'])).toEqual([
    { key: 'display1', region: HIGHLIGHT },
  ])
  expect(graphViewHighlights(views, 'lgvB', ['hg38'])).toEqual(pinned)
  expect(graphViewHighlights(views, 'lgvB', ['mm39'])).toEqual([])
})

test("a graph view opened from a track, carrying the track's pins, draws them once", () => {
  const PIN = { ...HIGHLIGHT, label: 'DEL 53 bp' }
  const viewA = {
    ...linearView('lgvA'),
    tracks: [
      {
        displays: [
          {
            id: 'display1',
            type: 'LinearGraphDisplay',
            pinnedHighlights: [PIN],
          },
        ],
      },
    ],
  }
  const opened = graphView({ connectedViewId: 'lgvA', pinnedHighlights: [PIN] })
  const viewB = {
    ...linearView('lgvB'),
    tracks: [
      {
        displays: [
          {
            id: 'display2',
            type: 'LinearGraphDisplay',
            pinnedHighlights: [PIN],
          },
        ],
      },
    ],
  }
  const bands = graphViewHighlights([viewA, opened, viewB], 'lgvC', ['hg38'])
  expect(bands.filter(b => b.kind === 'pinned')).toHaveLength(1)
})
