#!/usr/bin/env bash
# Rebuilds the walk-file fixtures from their GFAs with gfa-to-tabix 5.0, in
# walk format 8, at the tile size the tests' windows assume, and the events
# fixture, its walk file and the events file beside it, with gfa-to-tabix
# 6.3.0, the first to write events files, and the one that marks gaps in an
# assembly with 6.7.0, the first to read a list of them.
# Usage: test_data/walks8/build.sh <gfa-to-tabix 5.0 binary> <gfa-to-tabix 6.3.0 binary> <gfa-to-tabix 6.7.0 binary>
set -euo pipefail
cd "$(dirname "$0")"
B=${1:?the gfa-to-tabix 5.0 binary}
E=${2:?the gfa-to-tabix 6.3.0 binary}
N=${3:?the gfa-to-tabix 6.7.0 binary}
build() {
  local name=$1 gfa=$2; shift 2
  "${BIN:-$B}" "$gfa" --walks -o "$name.tmp" "$@" > /dev/null 2>&1
  local out
  for out in "$name".tmp.*.walks.gz; do
    local sample=${out#"$name".tmp.}; sample=${sample%.walks.gz}
    mv "$out" "$name.$sample.walks.gz"
    mv "$out.idx" "$name.$sample.walks.gz.idx"
  done
}
build header header.GRCh38.gfa --refs GRCh38 --tile 1000
build twopart twopart.GRCh38.gfa --refs GRCh38 --tile 1000
build maxnode maxnode.GRCh38.gfa --refs GRCh38 --tile 1000
build follow follow.GRCh38.gfa --refs GRCh38 --tile 1000
build rejoin follow.GRCh38.gfa --refs GRCh38 --tile 10000
build skip skip.GRCh38.gfa --refs GRCh38 --tile 10
build skipfollow skipfollow.GRCh38.gfa --refs GRCh38 --tile 1000
build skipinv skipinv.GRCh38.gfa --refs GRCh38 --tile 1000
build inversion inversion.GRCh38.gfa --refs GRCh38 --tile 10000
build lanepairs lanepairs.GRCh38.gfa --refs GRCh38 --tile 1000
build chain chain.GRCh38.gfa --refs GRCh38 --tile 30000
BIN=$E build events events.GRCh38.gfa --refs GRCh38 --tile 10000
"$E" events events.GRCh38.walks.gz > /dev/null 2>&1
# paths named `sample#contig`, with no haplotype field
BIN=$E build twofield twofield.peach.gfa --refs peach --tile 1000
BIN=$N build assemblygap assemblygap.GRCh38.gfa --refs GRCh38 --tile 1000 --gaps assemblygap.gaps.bed
