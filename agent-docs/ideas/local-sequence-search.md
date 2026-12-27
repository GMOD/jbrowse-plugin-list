# Local sequence search on JBrowse Desktop

An idea, not a plan: nothing here is built. Written 2026-11-25 from a read of
jbrowse-plugin-blat 1.1.1 and jbrowse-components `951e8b5d22`.

The question was whether jbrowse-plugin-blat could let a Desktop user search
their own genome with a locally installed BLAT, for assemblies UCSC does not
host.

## Recommendation

- Do not build local kent BLAT.
- If local search is worth having, build it as a minimap2-backed JBrowse Desktop
  feature in jbrowse-components.
- Leave jbrowse-plugin-blat as the UCSC-hosted path.

## Why local kent BLAT is not worth it

It is technically easy and practically awkward.

- **Licence.** BLAT is free for academic, nonprofit and personal use only, so
  neither the plugin nor Desktop can bundle it. Every user installs kent tools
  by hand before a first search, and a commercial user needs their own licence.
- **Genome file.** `blat` reads `.2bit` or plain FASTA from disk. A bgzipped or
  remote assembly needs a local copy, and `faToTwoBit` (another kent tool) if
  the user wants `.2bit`. Whether kent's reader takes bgzip directly was not
  checked.
- **Indexing.** Standalone `blat` re-indexes the genome on every query: seconds
  for a small genome, minutes and several GB of RAM for a human-sized one.
  Avoiding that means managing a `gfServer` daemon and querying it with
  `gfClient`.
- **Windows.** UCSC publishes no native Windows binaries.
- **Reach.** The plugin loads only from hub configs and is `unlisted` in the
  store, so a user who opens their own genome in Desktop, the audience for this
  feature, does not have the plugin at all.

What makes it technically easy, for the record:

- Desktop's main window runs with `nodeIntegration: true` and
  `contextIsolation: false` (`products/jbrowse-desktop/electron/window.ts`), so
  a UMD plugin can call `window.require('child_process')` with no Desktop
  release and no new IPC channel.
- A local run writes PSL with the columns hgBlat's JSON carries, so a PSL-text
  parser feeding `PslRow` (`src/blatQuery.ts`) would leave `pslToSam`, the
  splice-junction step, the results widget and the launch items unchanged.
- `tName` comes from the user's own file, so hits need no UCSC alias
  resolution.
- The one code change of substance is in `runQuery` (`src/useUcscQuery.ts`),
  which always hands `fetchResult` a `runUcscFetch` and would need a second,
  spawn-based path.

## Why minimap2 instead

- **Licence.** MIT, so Desktop can ship the binary and the user installs
  nothing.
- **Genome file.** It reads FASTA directly, gzipped included, so it can point at
  the file the assembly already uses. A remote assembly still needs a local
  copy.
- **Output.** It emits SAM, which the BLAT result track already consumes through
  `SamAdapter`. No PSL conversion; the results list would build its rows from
  SAM.
- **Spliced queries.** `-x splice` covers the mRNA-to-genome case.
- **Indexing.** A human-sized index takes a minute or two and can be saved as a
  `.mmi` file and reused, so there is no daemon.

What it costs:

- **Short queries.** minimap2 is weak below roughly 50–100 bp, so primer-sized
  searches do worse than BLAT. NCBI `blastn` (public domain, bundleable, has
  Windows binaries) covers that range if it matters.
- **No in-silico PCR equivalent.**
- **Where the code lives.** A bundled binary ships with Desktop, so this is a
  jbrowse-components change. The dialog and results UI in this plugin are a
  model to copy, not code to share.

## If it is built

- Keep any binary or index path out of sessions and configs. A path read from a
  shared `.jbrowse` file would let that file make Desktop execute an arbitrary
  program. Store it per machine.
- Spawn from the main process behind an IPC handler, so the child is killed on
  cancel and on app quit.
- Default the genome file from the assembly's sequence adapter when it is local.
- Drop the UCSC-specific limits (25,000 bp per sequence, 25 records), which are
  hgBlat's, not the aligner's.
