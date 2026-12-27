import { readFileSync } from 'node:fs'

import { EXON_COLOR } from '@jbrowse/bandage-core/genes/exonOutline'
import { cssAbgr } from '@jbrowse/bandage-core/grammar/scale'
import { getSnapshot } from '@jbrowse/mobx-state-tree'
import { render } from '@testing-library/react'
import { autorun } from 'mobx'
import { createElement } from 'react'

import GenePins from '../GraphGenomeView/components/GenePins'
import { drawnLegendSections } from '../GraphGenomeView/legendSections'
import { restoredView } from '../GraphGenomeView/modelTestSupport'
import { forceGraph, wait } from './displayTestSupport'

import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'

const RED = '#d62728'
const GREY = '#9a9a9a'
// bandage-core writes a gene's ink as rgba() to 39.2.0 and as hex after it
const RED_INK = /rgba\(214,39,40,1\)|#d62728/
const PLAIN = { nodes: { encoding: { color: { value: '#c9ced6' } } } }
const BY_PREFIX = {
  field: "jexl:substring(feature.name || '', 0, 3)",
  scale: { domain: ['ins'], range: [RED], unknown: GREY },
  legend: { title: 'Gene name' },
}

const stating = (color: Record<string, unknown>) => ({ encoding: { color } })

async function colored({
  lane = {},
  genes = {},
  nodes = PLAIN,
}: {
  lane?: Record<string, unknown>
  genes?: Record<string, unknown>
  nodes?: Record<string, unknown>
}) {
  const { view, pane } = await forceGraph({
    display: { ...nodes, ...(Object.keys(genes).length > 0 ? { genes } : {}) },
    geneLaneColor: lane,
  })
  await wait(0)
  const inks = () =>
    Object.fromEntries(
      pane.genePins.map(({ gene }) => [
        gene.name,
        pane.geneColors?.inkOf(gene),
      ]),
    )
  const key = () =>
    drawnLegendSections(pane)
      .find(section => section.testid === 'graph-gene-legend')
      ?.rows.map(({ label }) => label)
  const markup = () => {
    const { container, unmount } = render(
      createElement(GenePins, { model: pane }),
    )
    const html = container.innerHTML
    unmount()
    return html
  }
  return { view, pane, inks, key, markup }
}

const ink = (css: string) => cssAbgr(css)

test('a gene track with the stock colour leaves the gold outlines', async () => {
  const { pane, key, markup } = await colored({})
  expect(pane.genePins.map(pin => pin.gene.name)).toEqual(['IS1', 'insB5'])
  expect(pane.geneColors).toBe(undefined)
  expect(markup()).toContain(EXON_COLOR)
  expect(key()).toEqual(['gene'])
})

test("the genes take the gene track's own colour: a constant, a callback, or a field's listed values", async () => {
  const value = await colored({ lane: { value: 'tomato' } })
  expect(value.inks()).toEqual({ IS1: ink('#ff6347'), insB5: ink('#ff6347') })
  expect(value.markup()).not.toContain(EXON_COLOR)

  const callback = await colored({
    lane: { value: `jexl:feature.type=='gene'?'${RED}':'grey'` },
  })
  expect(callback.inks()).toEqual({ IS1: ink('#808080'), insB5: ink(RED) })
  expect(callback.key()).toEqual(['colored as in K12 genes'])

  const field = await colored({ lane: BY_PREFIX })
  expect(field.inks()).toEqual({ IS1: ink(GREY), insB5: ink(RED) })
  expect(field.key()).toEqual(['Gene name', 'ins', 'other'])
})

test('a track whose colours follow the values it has loaded keeps the gold outlines', async () => {
  expect((await colored({ lane: { field: 'type' } })).pane.geneColors).toBe(
    undefined,
  )
  expect(
    (await colored({ lane: { field: 'score', scale: { scheme: 'viridis' } } }))
      .pane.geneColors,
  ).toBe(undefined)
})

test("the graph track's own genes.encoding.color wins over the gene track's", async () => {
  const stated = await colored({
    lane: { value: 'tomato' },
    genes: { encoding: { color: { value: '#1f77b4' } } },
  })
  expect(stated.inks()).toEqual({ IS1: ink('#1f77b4'), insB5: ink('#1f77b4') })

  const named = await colored({ genes: stating({ value: 'tomato' }) })
  expect(named.pane.specProblems).toEqual([])
  expect(named.inks()).toEqual({ IS1: ink('#ff6347'), insB5: ink('#ff6347') })

  const byField = await colored({ genes: { encoding: { color: BY_PREFIX } } })
  expect(byField.pane.specProblems).toEqual([])
  expect(byField.inks()).toEqual({ IS1: ink(GREY), insB5: ink(RED) })
  expect(byField.key()).toEqual(['Gene name', 'ins', 'other'])
})

test("a colour picked on the gene track's lane is the graph's while the lane is shown", async () => {
  const { view, inks } = await colored({ lane: { value: RED } })
  view.showTrack('K12_genes')
  const lane = view.tracks.at(-1)!.displays[0]!.configuration as unknown as {
    encoding: { color: { setSlot: (slot: string, value: unknown) => void } }
  }
  lane.encoding.color.setSlot('value', '#1f77b4')
  expect(inks()).toEqual({ IS1: ink('#1f77b4'), insB5: ink('#1f77b4') })
})

test('genes whose colour alone changes are drawn in the new one', async () => {
  const { pane, inks, markup } = await colored({ genes: stating(BY_PREFIX) })
  const stop = autorun(() => pane.genePins)
  expect(inks()).toEqual({ IS1: ink(GREY), insB5: ink(RED) })
  pane.writeSpec(
    ['genes', 'encoding', 'color', 'field'],
    "jexl:feature.name=='IS1' ? 'ins' : 'no'",
  )
  expect(inks()).toEqual({ IS1: ink(RED), insB5: ink(GREY) })
  expect(markup()).toMatch(RED_INK)
  stop()
})

test('a lane showing a display other than the first one listed gives its own colour', async () => {
  const { view, inks } = await colored({ lane: { value: RED } })
  view.showTrack('K12_genes', {}, { type: 'OtherGeneLaneDisplay' })
  expect(inks()).toEqual({ IS1: undefined, insB5: undefined })
})

test('a filled gene lights with its node, hovered or selected, and an outlined one leaves that to the node', async () => {
  const lane = { value: RED }
  const { pane } = await colored({ lane })
  const { nodeId } = pane.genePins[0]!.exonsByNode[0]!
  const lit = () => {
    const { container, unmount } = render(
      createElement(GenePins, { model: pane }),
    )
    const paths = container.querySelectorAll(
      '[data-testid="graph-lit-genes"] path',
    )
    const opacities = [...paths].map(path =>
      path.getAttribute('stroke-opacity'),
    )
    unmount()
    return opacities.map(opacity => Number(opacity).toFixed(2))
  }
  expect(lit()).toEqual([])
  pane.setHoveredNode(nodeId)
  expect(lit()).toEqual(['0.13'])
  pane.setSelectedNode(nodeId)
  expect(lit()).toEqual(['0.38'])

  const ramp = { nodes: { encoding: { color: { field: 'position' } } } }
  const outlined = await colored({ lane, nodes: ramp })
  outlined.pane.setHoveredNode(nodeId)
  expect(outlined.pane.litGenes).toEqual([])
})

test('an expression that does not compile is said in the corner and draws gold', async () => {
  const { pane, markup } = await colored({
    genes: stating({ ...BY_PREFIX, field: 'jexl:feature.(' }),
  })
  expect(pane.notices).toEqual([
    expect.stringMatching(/^genes\.encoding\.color does not compile/),
  ])
  expect(markup()).toContain(EXON_COLOR)
})

test('the genes fill nodes of one colour, and outline nodes whose colours tell something', async () => {
  const lane = { value: RED }
  const filled = ({ pane }: Awaited<ReturnType<typeof colored>>) =>
    pane.genePins.map(pin => pane.geneColors?.fills(pin.gene, pin.onReference))
  expect(filled(await colored({ lane }))).toEqual([true, true])
  const ramp = { nodes: { encoding: { color: { field: 'position' } } } }
  expect(filled(await colored({ lane, nodes: ramp }))).toEqual([false, false])
})

test('the view a track opens keeps the colour the track states, saved and read back', async () => {
  const color = { field: 'type', scale: { domain: ['gene'], scheme: 'set1' } }
  const { pane } = await colored({ genes: stating(color) })
  const spec = JSON.parse(JSON.stringify(pane.graphViewSpec!.spec)) as GraphSpec
  expect(getSnapshot(restoredView({ spec }))).toMatchObject({
    spec: { genes: stating(color) },
  })
})

test("docs/genes.md's graph track is taken whole, its two keys' words included", async () => {
  const [, json] =
    /```json\n(\{\s+"type": "LinearGraphDisplay"[^]*?)```/.exec(
      readFileSync('docs/genes.md', 'utf8'),
    ) ?? []
  const { type: _, ...stated } = JSON.parse(json!) as Record<string, unknown>
  const { pane } = await forceGraph({ display: stated })
  expect(pane.specProblems).toEqual([])
  expect(pane.hostSpec).toMatchObject(stated)
})

test("the SVG export draws the genes in the track's colours", async () => {
  const { pane } = await colored({ lane: BY_PREFIX })
  const svg = pane.figure()
  expect(svg).toMatch(new RegExp(`stroke="(${RED_INK.source})"`))
  expect(svg).not.toContain(EXON_COLOR)
})
