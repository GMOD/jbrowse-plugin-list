import { myfetch, uniprotGffUrl } from 'p2s_mapper'

import type { SourceRecords } from './variantEffects'

export interface UniProtFeature {
  type: string
  start: number
  end: number
  description: string
  uniqueId: string
}

/** A bond's two positions are its whole meaning, not the residues between. */
export const ENDPOINT_PAIR_TYPES = new Set(['Disulfide bond', 'Cross-link'])

function decodedNote(note: string) {
  try {
    return decodeURIComponent(note)
  } catch {
    return note
  }
}

export function parseUniProtGff(text: string) {
  const features: UniProtFeature[] = []
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || !line.trim()) {
      continue
    }
    const parts = line.split('\t')
    if (parts.length < 9) {
      continue
    }
    const type = parts[2]
    const start = Number.parseInt(parts[3] ?? '', 10)
    const end = Number.parseInt(parts[4] ?? '', 10)
    const attributes = parts[8] ?? ''

    const note = attributes
      .split(';')
      .find(attr => attr.startsWith('Note='))
      ?.slice('Note='.length)

    if (type && start >= 1 && end >= start) {
      features.push({
        type,
        start,
        end,
        description: decodedNote(note ?? ''),
        uniqueId: `${type}-${start}-${end}-${features.length}`,
      })
    }
  }

  return features
}

const entries = new Map<string, Promise<UniProtFeature[]>>()

// a stalled download fails here and is forgotten, where it otherwise held
// every later read, a Retry's included, on the same pending promise
const DOWNLOAD_TIMEOUT_MS = 45_000

/**
 * A UniProt entry's features, downloaded once a page for the alignment
 * strip and every lookup column reading the `uniprot` source. A failed or
 * stalled download is forgotten, so a retry asks again.
 */
export function loadUniProtFeatures(accession: string) {
  const pending =
    entries.get(accession) ??
    myfetch(uniprotGffUrl(accession), {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    }).then(async r => parseUniProtGff(await r.text()))
  entries.set(accession, pending)
  pending.catch(() => {
    if (entries.get(accession) === pending) {
      entries.delete(accession)
    }
  })
  return pending
}

/**
 * One record per residue a feature covers, at its 1-based UniProt position,
 * a bond's two ends alone. The GFF states no length, so the positions a count
 * reads 0 on run to the last any feature reaches, which the entry's Chain
 * does.
 */
export function uniProtFeatureRecords(
  features: readonly UniProtFeature[],
): SourceRecords {
  const records = features.flatMap(({ type, start, end, description }) => {
    const fields = { type, description }
    const positions = ENDPOINT_PAIR_TYPES.has(type)
      ? [...new Set([start, end])]
      : Array.from({ length: end - start + 1 }, (_, i) => start + i)
    return positions.map(position => ({ position, fields }))
  })
  const length = features.reduce((last, f) => Math.max(last, f.end), 0)
  return {
    records,
    positions: Array.from({ length }, (_, i) => i + 1),
  }
}
