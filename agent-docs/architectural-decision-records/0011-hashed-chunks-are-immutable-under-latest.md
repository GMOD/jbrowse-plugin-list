# ADR 0011 — Hashed chunks are immutable under `latest/`, and the graph plugin's entry lives ten minutes

- **Status:** Accepted
- **Date:** 2026-12-21
- **Affected:** `upload.sh`, which replaces the inline `upload` script; narrows
  ADR 0002's `no-cache` rule for `latest/`

## Context

A session evaluates a runtime plugin in the page and again in every RPC worker.
One launch of the dog pangenome config fetched GraphGenomeView's 46 files 190
times, and `no-cache` made each fetch a conditional request, on a first visit as
on a repeat one.

Measured by replaying the hosted files in headless Chrome on 4 cores with 80 ms
round trips, median of 3, time until every track had drawn:

| `latest/` headers                     | dog launch |
| ------------------------------------- | ---------: |
| all `no-cache`                        |     3.56 s |
| chunks immutable                      |     3.27 s |
| chunks immutable, entry `max-age=600` |     2.97 s |

## Decision

| path under `latest/`                   | cache-control                 |
| -------------------------------------- | ----------------------------- |
| `dist/chunks/**`, every plugin         | `max-age=31536000, immutable` |
| the GraphGenomeView entry (`*.esm.js`) | `max-age=600`                 |
| everything else                        | `no-cache, must-revalidate`   |

Chunk names are esbuild's `[name]-[hash]`, so a changed chunk is a new name.
`rclone copy` never deletes (ADR 0005), so an entry held for ten minutes still
finds the chunks it imports. Chunks upload before the entries naming them.

Only GraphGenomeView's entry is cached: it is the plugin measured, and the
configs naming it are the pangenome ones.

## Consequences

- A GraphGenomeView release or rollback reaches a browser that loaded the plugin
  in the last ten minutes up to ten minutes late. `pnpm invalidate` clears the
  edge and not the browser.
- `--checksum` skips an unchanged object, so a header change here does not reach
  objects already uploaded. GraphGenomeView's were rewritten in place on S3.
- A plugin that puts an unhashed file in `dist/chunks/` would freeze it for a
  year.
