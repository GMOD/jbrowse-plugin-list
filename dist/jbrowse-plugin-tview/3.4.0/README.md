# jbrowse-plugin-tview

A `samtools tview` style view for JBrowse 2. It loads BAM/CRAM reads into
[react-msaview](https://github.com/GMOD/react-msaview) as a multiple alignment,
so the bases a read inserts get columns of their own.

Each figure is JBrowse's pileup of some reads above a tview of the same reads,
PacBio HiFi from the GIAB Ashkenazi trio.

## A repeat expansion

![The ATXN3 CTG repeat in HG004. Above, a JBrowse pileup where half the reads have a purple box labelled 24 to 40 at one of two positions, with an orange bar through most of them. Below, a tview of the same reads with the repeat laid out a copy per block and a copy count beside each row, under an orange bracket: 21 in the rows headed 21 copies, 30 reads, whose 13 extra CTG copies are drawn as letters in columns filled orange, and 8 in the rows headed reference, 21 reads](img/repeat-atxn3-hg004.png)

The pileup has a box with a length on each expanded read. The tview counts the
copies in each read: 21 on one allele of ATXN3, and the reference's 8 on the
other. The expansion has one colour in both views. [Open it
live][tview-demo-atxn3-hg004].

## An insertion

![A 50bp insertion in HG002 after chr1:18,094,810. Above, a JBrowse pileup with a purple box labelled 50 on about half the reads and an orange bar through them. Below, a tview where those reads are headed +50bp, 22 reads, under an orange bracket labelled +50bp, their 50 inserted bases in columns and identical from read to read, above the rows headed reference, 24 reads](img/insertion-50bp.png)

Where the pileup has a box labelled 50, the tview has the 50 bases, in the reads
named `+50bp` above the reads named `reference`. [Open it
live][tview-demo-ins50].

## Several samples

![A 283bp Alu insertion in NPHP4 in the GIAB trio, at 3px a base, in a band per sample. The inserted columns are filled in the rows headed +283bp in the son's band and in the father's, and empty in the rows headed reference, which are all of the mother's band](img/insertion-alu-trio.png)

A band per file. The son and the father have this 283bp Alu in half their reads,
and the mother has none of it. [Open it live][tview-demo-alu-trio].

## Use it

- From an alignments track's menu, choose **Launch tview for visible region**
- Or drag across the genome view's ruler and choose **Launch › Tview of all
  alignments tracks**
- Or open one from a
  [session or a URL](docs/usage.md#as-a-session-with-no-click-path)

The plugin needs a JBrowse v5 host, which today means
[JBrowse Web nightly](https://jbrowse.org/code/jb2/main/) or a `5.0.0-beta`
build.

## Documentation

- [Using the view](docs/usage.md): launching, sessions, base modifications,
  limits
- [Insertions](docs/insertions.md): how they are aligned, grouped and bracketed
- [Tandem repeats](docs/tandem-repeats.md): the copy-per-block layout, and copy
  counts checked against the GIAB trio
- [Live demos](docs/demos.md): every figure as a link
- [Development](docs/development.md): building, figures, measurements

<!-- demo-urls -->

[tview-demo-alu-trio]:
  https://jbrowse.org/code/jb2/main/index.html?config=/demos/tview/config.json&session=spec-%7B%22sessionName%22%3A%22alu-trio%22%2C%22views%22%3A%5B%7B%22id%22%3A%22lgv%22%2C%22type%22%3A%22LinearGenomeView%22%2C%22loc%22%3A%22chr1%3A5%2C934%2C190..5%2C934%2C390%22%2C%22assembly%22%3A%22hg19%22%2C%22tracks%22%3A%5B%7B%22trackId%22%3A%22HG002%22%2C%22displaySnapshot%22%3A%7B%22height%22%3A55%7D%7D%2C%7B%22trackId%22%3A%22HG003%22%2C%22displaySnapshot%22%3A%7B%22height%22%3A55%7D%7D%2C%7B%22trackId%22%3A%22HG004%22%2C%22displaySnapshot%22%3A%7B%22height%22%3A55%7D%7D%5D%7D%2C%7B%22id%22%3A%22tview%22%2C%22type%22%3A%22TView%22%2C%22displayName%22%3A%22alu-trio%22%2C%22assembly%22%3A%22hg19%22%2C%22loc%22%3A%22chr1%3A5%2C934%2C190..5%2C934%2C390%22%2C%22tracks%22%3A%5B%7B%22trackId%22%3A%22HG002%22%2C%22sample%22%3A%22HG002%20(son)%22%7D%2C%7B%22trackId%22%3A%22HG003%22%2C%22sample%22%3A%22HG003%20(father)%22%7D%2C%7B%22trackId%22%3A%22HG004%22%2C%22sample%22%3A%22HG004%20(mother)%22%7D%5D%2C%22connectedViewId%22%3A%22lgv%22%2C%22height%22%3A900%2C%22colWidth%22%3A3%2C%22rowHeight%22%3A5%2C%22treeAreaWidth%22%3A220%7D%5D%7D
[tview-demo-ins50]:
  https://jbrowse.org/code/jb2/main/index.html?config=/demos/tview/config.json&session=spec-%7B%22sessionName%22%3A%22ins50%22%2C%22views%22%3A%5B%7B%22id%22%3A%22lgv%22%2C%22type%22%3A%22LinearGenomeView%22%2C%22loc%22%3A%22chr1%3A18%2C094%2C785..18%2C094%2C850%22%2C%22assembly%22%3A%22hg19%22%2C%22tracks%22%3A%5B%7B%22trackId%22%3A%22HG002%22%2C%22displaySnapshot%22%3A%7B%22height%22%3A260%7D%7D%5D%7D%2C%7B%22id%22%3A%22tview%22%2C%22type%22%3A%22TView%22%2C%22displayName%22%3A%22ins50%22%2C%22assembly%22%3A%22hg19%22%2C%22loc%22%3A%22chr1%3A18%2C094%2C785..18%2C094%2C850%22%2C%22tracks%22%3A%5B%7B%22trackId%22%3A%22HG002%22%2C%22sample%22%3A%22HG002%20(son)%22%7D%5D%2C%22connectedViewId%22%3A%22lgv%22%2C%22height%22%3A900%2C%22colWidth%22%3A10%2C%22rowHeight%22%3A10%2C%22treeAreaWidth%22%3A120%2C%22consensusInGaps%22%3Afalse%7D%5D%7D
[tview-demo-atxn3-hg004]:
  https://jbrowse.org/code/jb2/main/index.html?config=/demos/tview/config.json&session=spec-%7B%22sessionName%22%3A%22atxn3-hg004%22%2C%22views%22%3A%5B%7B%22id%22%3A%22lgv%22%2C%22type%22%3A%22LinearGenomeView%22%2C%22loc%22%3A%22chr14%3A92%2C537%2C335..92%2C537%2C400%22%2C%22assembly%22%3A%22hg19%22%2C%22tracks%22%3A%5B%7B%22trackId%22%3A%22HG004%22%2C%22displaySnapshot%22%3A%7B%22height%22%3A260%7D%7D%5D%7D%2C%7B%22id%22%3A%22tview%22%2C%22type%22%3A%22TView%22%2C%22displayName%22%3A%22atxn3-hg004%22%2C%22assembly%22%3A%22hg19%22%2C%22loc%22%3A%22chr14%3A92%2C537%2C335..92%2C537%2C400%22%2C%22tracks%22%3A%5B%7B%22trackId%22%3A%22HG004%22%2C%22sample%22%3A%22HG004%20(mother)%22%7D%5D%2C%22connectedViewId%22%3A%22lgv%22%2C%22height%22%3A900%2C%22colWidth%22%3A10%2C%22rowHeight%22%3A10%2C%22treeAreaWidth%22%3A120%2C%22consensusInGaps%22%3Afalse%7D%5D%7D

<!-- /demo-urls -->
