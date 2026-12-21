import { parseGaf, parseGafLine } from '@jbrowse/bandage-core/gaf/parseGaf'
import { cachedSetup } from '@jbrowse/core/data_adapters/BaseAdapter'
import { Inflate } from 'pako-esm2'

import type { TabixIndexedFile } from '@gmod/tabix'
import type { GafRecord } from '@jbrowse/bandage-core/gaf/parseGaf'

interface WholeFile {
  stat(): Promise<{ size: number }>
  readFile(opts?: { signal?: AbortSignal }): Promise<Uint8Array>
}

export interface GafReads {
  records: GafRecord[]
  // reads over the nodes before sampling
  total: number
}

// The tube map lays reads out on the main thread at about 40 ms per thousand
export const MAX_READS = 5000

// The most of an unindexed GAF read whole, as stored and once unpacked
const MAX_UNINDEXED_BYTES = 50 * 2 ** 20

export class UnindexedGafTooLargeError extends Error {
  override name = 'UnindexedGafTooLargeError'

  constructor(size?: number) {
    const limit = `the ${MAX_UNINDEXED_BYTES / 2 ** 20} MB read whole without an index`
    super(
      `this GAF ${size === undefined ? `unpacks to more than ${limit}` : `is ${(size / 2 ** 20).toFixed(0)} MB, over ${limit}`}; on a graph with numeric node ids, a bgzipped copy indexed with tabix -p gaf is read by window`,
    )
  }
}

const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b

// Every member of a gzip, as bgzip writes many, unpacked as a stream that
// stops once past the cap, so a small gzip of a huge file costs no more than
// the cap does
function unpackCapped(bytes: Uint8Array) {
  const decoder = new TextDecoder()
  const parts: string[] = []
  let unpacked = 0
  let offset = 0
  while (offset < bytes.length && isGzip(bytes.subarray(offset))) {
    const inflator = new Inflate(undefined)
    inflator.onData = (chunk: Uint8Array) => {
      unpacked += chunk.length
      if (unpacked > MAX_UNINDEXED_BYTES) {
        throw new UnindexedGafTooLargeError()
      }
      parts.push(decoder.decode(chunk, { stream: true }))
    }
    inflator.push(bytes.subarray(offset), false)
    if (inflator.err) {
      throw new Error(`problem decompressing gzip: ${inflator.msg}`)
    }
    if (!inflator.ended) {
      throw new Error('problem decompressing gzip: unexpected end of file')
    }
    offset += inflator.strm?.next_in ?? bytes.length
  }
  parts.push(decoder.decode())
  return parts.join('')
}

// Evenly spaced, so a pileup thins out rather than losing its right half
function sample(records: GafRecord[], max: number) {
  if (records.length <= max) {
    return records
  }
  const stride = records.length / max
  return Array.from({ length: max }, (_, k) => records[Math.floor(k * stride)]!)
}

const touches = (record: GafRecord, names: ReadonlySet<string>) =>
  record.path.some(step => names.has(step.name))

// The lowest and highest of the names as node ids, or undefined where one is
// not numeric, such as an rGFA's s1, s2, which a GAF index cannot key
function nodeIdSpan(names: ReadonlySet<string>) {
  let lo = Infinity
  let hi = -Infinity
  let numeric = true
  for (const name of names) {
    const id = Number(name)
    if (Number.isInteger(id)) {
      lo = Math.min(lo, id)
      hi = Math.max(hi, id)
    } else {
      numeric = false
    }
  }
  return numeric ? { lo, hi } : undefined
}

// A GAF over a graph's segments: bgzipped and indexed with `tabix -p gaf`,
// which keys each line by its lowest and highest node id and so is read by
// window only over numeric segment names, or plain or gzipped and read whole,
// as an indexed one is over names that are not numeric.
export class GafFile {
  // Shared by every window, so the signal is cachedSetup's own, which aborts
  // once no caller is left waiting
  private whole = cachedSetup({
    setup: async ({ signal }) => {
      const { size } = await this.file.stat()
      if (size > MAX_UNINDEXED_BYTES) {
        throw new UnindexedGafTooLargeError(size)
      }
      const bytes = await this.file.readFile({ signal })
      return parseGaf(
        isGzip(bytes) ? unpackCapped(bytes) : new TextDecoder().decode(bytes),
      )
    },
  })

  constructor(
    private file: WholeFile,
    private tabix?: TabixIndexedFile,
  ) {}

  private async readIndexed(
    tabix: TabixIndexedFile,
    { lo, hi }: { lo: number; hi: number },
    names: ReadonlySet<string>,
    signal?: AbortSignal,
  ) {
    const records: GafRecord[] = []
    if (lo <= hi) {
      // a GAF index ignores the refName, and getLines keeps a read whose node
      // ids span min..max when min < end && max >= start, hence hi + 1
      await tabix.getLines('{node}', lo, hi + 1, {
        signal,
        lineCallback: line => {
          const record = parseGafLine(line)
          if (record && touches(record, names)) {
            records.push(record)
          }
        },
      })
    }
    return records
  }

  // Starts reading an unindexed GAF whole, for reads asked of it later
  async prefetch({ signal }: { signal?: AbortSignal } = {}) {
    if (!this.tabix) {
      await this.whole({ signal })
    }
  }

  async readsOver(
    names: ReadonlySet<string>,
    { signal }: { signal?: AbortSignal } = {},
  ): Promise<GafReads> {
    const span = this.tabix ? nodeIdSpan(names) : undefined
    const records =
      this.tabix && span
        ? await this.readIndexed(this.tabix, span, names, signal)
        : (await this.whole({ signal })).filter(r => touches(r, names))
    return { records: sample(records, MAX_READS), total: records.length }
  }
}
