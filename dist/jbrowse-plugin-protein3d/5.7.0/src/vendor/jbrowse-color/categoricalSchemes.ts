// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/ui/colors.ts (category10, dark2, set2, okabeIto, tolBright, tolMuted, set1Published, hexList, vegaTableau10, vegaTableau20, schemePalettes, schemeLaps, schemeLapColors)
// sha256 db90e4525bed32a73ceb5f7c447869887482c8d8430b325003d19badd0ff0f50 of what follows; edit the host and re-sync.

import { PALETTE_LAP_TONES, ROW_MAX_LIGHTNESS, lapColorAt } from './rowPalette'

import type { CategoricalSchemeName } from './colorScale'

export const category10 = [
  '#1f77b4',
  '#ff7f0e',
  '#2ca02c',
  '#d62728',
  '#9467bd',
  '#8c564b',
  '#e377c2',
  '#7f7f7f',
  '#bcbd22',
  '#17becf',
]

export const dark2 = [
  '#1b9e77',
  '#d95f02',
  '#7570b3',
  '#e7298a',
  '#66a61e',
  '#e6ab02',
  '#a6761d',
  '#666666',
]

export const set2 = [
  '#66c2a5',
  '#fc8d62',
  '#8da0cb',
  '#e78ac3',
  '#a6d854',
  '#ffd92f',
  '#e5c494',
  '#b3b3b3',
]

const okabeIto = [
  '#e69f00',
  '#56b4e9',
  '#009e73',
  '#f0e442',
  '#0072b2',
  '#d55e00',
  '#cc79a7',
]

// Paul Tol, "Color Schemes", SRON/EPS/TN/09-002 (2021), the bright scheme
const tolBright = [
  '#4477aa',
  '#ee6677',
  '#228833',
  '#ccbb44',
  '#66ccee',
  '#aa3377',
]

// Paul Tol, "Color Schemes", SRON/EPS/TN/09-002 (2021), the muted scheme
const tolMuted = [
  '#cc6677',
  '#332288',
  '#ddcc77',
  '#117733',
  '#88ccee',
  '#882255',
  '#44aa99',
  '#999933',
  '#aa4499',
]

const set1Published = [
  '#e41a1c',
  '#377eb8',
  '#4daf4a',
  '#984ea3',
  '#ff7f00',
  '#ffff33',
  '#a65628',
  '#f781bf',
  '#999999',
]

const hexList = (packed: string) =>
  Array.from(
    { length: packed.length / 6 },
    (_, i) => `#${packed.slice(i * 6, i * 6 + 6)}`,
  )

const vegaTableau10 = hexList(
  '4c78a8f58518e4575672b7b254a24beeca3bb279a2ff9da69d755dbab0ac',
)

const vegaTableau20 = hexList(
  '4c78a89ecae9f58518ffbf7954a24b88d27ab79a20f2cf5b43989483bcb6e45756ff9d9879706ebab0acd67195fcbfd2b279a2d6a5c99e765fd8b5a5',
)

export const schemePalettes: Readonly<
  Record<CategoricalSchemeName, readonly string[]>
> = {
  tableau10: vegaTableau10,
  tableau20: vegaTableau20,
  category10,
  set1: set1Published,
  set2,
  dark2,
  okabeito: okabeIto,
  tolbright: tolBright,
  tolmuted: tolMuted,
}

const schemeLaps = new Map<CategoricalSchemeName, readonly string[]>()

// The scheme's colors, then each re-lit lap of them as the row palette's
// are: what an ordinal scale under the scheme continues into past them
export function schemeLapColors(scheme: CategoricalSchemeName) {
  let laps = schemeLaps.get(scheme)
  if (!laps) {
    const hexes = schemePalettes[scheme]
    laps = Array.from(
      { length: hexes.length * PALETTE_LAP_TONES.length },
      (_, i) => lapColorAt(hexes, i, ROW_MAX_LIGHTNESS),
    )
    schemeLaps.set(scheme, laps)
  }
  return laps
}
