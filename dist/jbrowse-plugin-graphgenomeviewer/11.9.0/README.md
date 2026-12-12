# jbrowse-plugin-graphgenomeviewer

A JBrowse 2 plugin that draws pangenome graphs, as a track in a linear view or
in a graph genome view of its own, with haplotypes, bubbles and genes marked. It
reads [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) walk files and graph
indexes, [gbz-base](https://github.com/jltsiren/gbz-base) databases and GFA
files ([data and track config](docs/data.md)).

[![C4 as a syng graph under RefSeq genes and two haplotypes' callset rows, each walk threaded round the graph once per pass](img/syng_c4_view.png)](docs/examples.md#syng-graphs-from-impg)

C4 as a [syng graph](docs/examples.md#syng-graphs-from-impg). Each walk threads
round the ring once per RCCX module: twice for GRCh38 (grey) and three times for
HG01978#2 (blue). HG01952#1 (orange) cuts across the HERV-K loop, and its
callset row shows a 6.4 kb deletion in C4A and another in C4B.

## Genes on the graph

With a gene track in the session, the plugin marks the genes on the graph:

- Each exon is a gold outline on the node it lies on, with the gene's name under
  it
- Hovering a node lists the genes over it
- A tube map in a graph genome view has gene rows above the tubes
- In walk rows, each haplotype's bar is boxed with the genes annotated on that
  haplotype's assembly

![GSTM1 and GSTM2 outlined and named on a force layout, under the RefSeq track the plugin read them from](img/genes_gstm1.png)

The genes come from a gene track already in the session, such as a RefSeq GFF3
on the reference assembly. The plugin picks the track by its type and name, and
**Graph settings... → Gene track** chooses another.
[Genes on the graph](docs/genes.md) has a config example, the rules of the pick,
and haplotype assemblies.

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

## Tutorials

[Hosting your own graph](https://jbrowse.org/jb2/docs/tutorials/pangenome_prepare_graph)
walks through the whole process with commands you can run. The
[pangenome tutorials](https://jbrowse.org/jb2/docs/tutorials/#pangenomes) cover
HPRC, pggb, Minigraph-Cactus, cattle and mouse graphs, and the
[user guide](https://jbrowse.org/jb2/docs/user_guides/graph_genome_view) covers
the view.

## Docs

In reading order:

- [Data and track config](docs/data.md): index a graph and write the track
- [Layouts, bubbles and genes](docs/layouts.md): the seven layouts and tube maps
- [Genes on the graph](docs/genes.md): adding a gene track, which track is read,
  haplotype assemblies, the repeat track
- [Haplotypes](docs/haplotypes.md): lifting, panels, colouring, walk rows
- [Worked examples](docs/examples.md): maize, and C4 as a syng graph
- [Config reference](docs/config.md): every config slot
- [How it works](docs/how-it-works.md): the libraries behind it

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

- [panbandage](https://github.com/GMOD/panbandage): the same layouts on a page
  of their own
- [ggbandage](https://github.com/GMOD/ggbandage) (R): Bandage layout in ggplot2
- [ggtubemap](https://github.com/GMOD/ggtubemap) (R): tube maps in ggplot2
- [pantubemap](https://github.com/cmdcolin/pantubemap): our fork of the tube map
  app

## Citation

If you use this in published work, please cite the JBrowse 2 paper:

Diesh C, Stevens G, Hogue G, Stein L, Holmes I. Scaling interactive genome
visualization in JBrowse 2. _Frontiers in Bioinformatics_ 6 (2026).
[doi:10.3389/fbinf.2026.2021678](https://www.frontiersin.org/journals/bioinformatics/articles/10.3389/fbinf.2026.2021678/abstract)

## License

GPL-3.0-or-later, based on work from Bandage and OGDF, both GPL.
