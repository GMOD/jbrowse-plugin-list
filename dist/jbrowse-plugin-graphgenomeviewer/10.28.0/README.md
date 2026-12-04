# jbrowse-plugin-graphgenomeviewer

- **In:** one of
  - a [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) walk file
    (`<prefix>.<sample>.walks.gz` beside its directory `.walks.gz.idx`), opened
    with File → **Open track**
  - a gfa-to-tabix graph index (`<prefix>.graph.bed.gz` beside its `.tbi`, or
    format 1's `.segs.bed.gz` and `.links.bed.gz` pair), opened the same way
  - a [gbz-base](https://github.com/jltsiren/gbz-base) database (`.gbz.db`),
    opened the same way
  - a GFA file (`.gfa` or `.gfa.gz`), opened whole with Add → **Graph genome
    view**
- **Out:** a graph track in a linear view, or a separate graph genome view, with
  haplotypes, bubbles and genes marked

[![C4 as a syng graph under RefSeq genes and two haplotypes' callset rows, each walk threaded round the graph once per pass](img/syng_c4_view.png)](docs/examples.md#syng-graphs-from-impg)

Each walk runs a thread per pass round the
[syng graph](docs/examples.md#syng-graphs-from-impg)'s ring, so the threads
count RCCX modules: GRCh38 (grey) has two and HG01978#2 (blue) three. HG01952#1
(orange) cuts across the HERV-K loop, and its callset row above shows a 6.4 kb
deletion in C4A and another in C4B, so both its C4 copies are short.

## Quick start

- Add the plugin to your JBrowse 5.0.0-beta.20 or later config:

  ```json
  {
    "plugins": [
      {
        "name": "GraphGenomeView",
        "esmUrl": "https://jbrowse.org/plugins/jbrowse-plugin-graphgenomeviewer/latest/dist/jbrowse-plugin-graphgenomeviewer.esm.js"
      }
    ]
  }
  ```

- Write a walk file from a base-level GFA with W or P lines
  (`vg convert -f graph.gbz` writes one):

  ```console
  gfa-to-tabix chr22.gfa --walks --refs GRCh38 -o chr22
  ```

- In an hg38 session, File → **Open track** on the url of
  `chr22.GRCh38.walks.gz`. The track redraws the graph for the view's window as
  you pan. [docs/data.md](docs/data.md) covers the other formats and the track
  config

- Explore:
  - Pick a layout from the track menu: force-directed, ordered, anchored, sample
    rows, walk rows or tube map ([docs/layouts.md](docs/layouts.md))
  - Lift haplotypes or show a panel per haplotype
    ([docs/haplotypes.md](docs/haplotypes.md))
  - Launch → **Graph genome view** on a track opens its cut as a view, where
    hovering a node bands its bp in the linear view
  - Export SVG from the track or the view

The [JBrowse tutorials](#tutorials) walk through the whole process with commands
you can run.

## Tutorials

In the [JBrowse 2 docs](https://jbrowse.org/jb2/docs/tutorials/):

- **[Hosting your own graph](https://jbrowse.org/jb2/docs/tutorials/pangenome_prepare_graph):**
  start here
- [pggb](https://jbrowse.org/jb2/docs/tutorials/pangenome_ecoli) and
  [Minigraph-Cactus](https://jbrowse.org/jb2/docs/tutorials/pangenome_cactus)
- [Cattle](https://jbrowse.org/jb2/docs/tutorials/pangenome_cattle) and
  [mouse](https://jbrowse.org/jb2/docs/tutorials/pangenome_mouse)
- HPRC release 2:
  [graph alleles](https://jbrowse.org/jb2/docs/tutorials/pangenome_hprc),
  [haplotypes](https://jbrowse.org/jb2/docs/tutorials/pangenome_hprc_haplotypes),
  [repeat lengths](https://jbrowse.org/jb2/docs/tutorials/pangenome_hprc_repeats)
- [User guide](https://jbrowse.org/jb2/docs/user_guides/graph_genome_view)

## Docs

In reading order:

- [Data and track config](docs/data.md): index a graph and write the track
- [Layouts, bubbles and genes](docs/layouts.md): the seven layouts, the
  reference strip, bubble halos, gene outlines, export, and
  [tube maps](docs/layouts.md#tube-maps), with their axes, box colour, panels,
  routes and reads
- [Haplotypes](docs/haplotypes.md): lifting, panels, colouring, walk rows
- [Worked examples](docs/examples.md): MaizeGDB's graph of one gene and a
  Minigraph-Cactus graph of maize chr8, with links that open each view, and C4
  built as a syng graph with impg and drawn with `bandage-figure`
- [Config reference](docs/config.md): every slot of the display and the
  adapters, and the view's props, generated from the schemas
- [How it works](docs/how-it-works.md): the libraries and data preparation tools
  the plugin is built on

[DEVELOPING.md](DEVELOPING.md) covers building, testing and releasing.

## Gallery

<table>
<tr>
<td><a href="docs/haplotypes.md#facets"><img src="img/force_kiv2_facet.png" width="260" alt="KIV-2, each haplotype's own loops a panel each"></a><br>KIV-2 loops, a panel per haplotype</td>
<td><a href="docs/layouts.md#routes-and-tube-colour"><img src="img/tube_map_c4_routes_by_population.png" width="260" alt="C4, a tube per route by superpopulation"></a><br>C4, a tube per route by superpopulation</td>
<td><a href="docs/layouts.md#panels"><img src="img/tube_map_cfhr_samples.png" width="260" alt="The CFHR3–CFHR1 deletion, a panel per sample"></a><br>The CFHR3–CFHR1 deletion, a panel per sample</td>
</tr>
<tr>
<td><a href="docs/layouts.md#bubbles"><img src="img/force_kiv2_bubbles.png" width="260" alt="KIV-2 bubbles under the HPRC bubbles track"></a><br>KIV-2 bubbles under the HPRC bubbles track</td>
<td><a href="docs/haplotypes.md#example-kiv-2-overlaid"><img src="img/force_kiv2_overlay.png" width="260" alt="KIV-2 expansions as extra loops, three walks overlaid"></a><br>KIV-2 expansions as extra loops</td>
</tr>
</table>

## See also

- [BandageJS](https://github.com/GMOD/BandageJS): standalone page with the same
  layouts
- [ggbandage](https://github.com/GMOD/ggbandage) (R): Bandage layout as ggplot2
  layers
- [ggtubemap](https://github.com/GMOD/ggtubemap) (R): tube map as ggplot2 layers
- [haplotubemap](https://github.com/cmdcolin/haplotubemap): our fork of the tube
  map app

## License

GPL-3.0-or-later, based on work from Bandage and OGDF, both GPL.
