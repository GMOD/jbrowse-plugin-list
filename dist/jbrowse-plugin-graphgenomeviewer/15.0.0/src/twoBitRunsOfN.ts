interface Reads {
  read: (length: number, position: number) => Promise<Uint8Array>
}

const SIGNATURE = 0x1a412743
// how much of the index is read at a time: hg38's 455 sequences take 9 kB
const INDEX_BYTES = 65_536
// and of a sequence's record at first: chr1 of hg38 has 168 runs, 1.3 kB
const RECORD_BYTES = 4096

/**
 * A sequence's runs of N, [start, end), by the list a .2bit keeps of them at the
 * head of its record, or undefined where the file has no such sequence. Two or
 * three small reads: the list of lower-case bases after it, 1.8 MB on hg38's chr6,
 * and the bases are left alone
 */
export async function twoBitRunsOfN(file: Reads, refName: string) {
  const view = async (length: number, position: number) => {
    const bytes = await file.read(length, position)
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  const head = await view(16, 0)
  const little = head.getUint32(0, true) === SIGNATURE
  if (!little && head.getUint32(0, false) !== SIGNATURE) {
    throw new Error('not a .2bit file')
  }
  // version 1 has offsets of 8 bytes
  const wide = head.getUint32(4, little) === 1
  const sequences = head.getUint32(8, little)
  const record = await recordOf(refName, sequences, wide, little, view)
  if (record === undefined) {
    return undefined
  }
  let data = await view(RECORD_BYTES, record)
  const runs = data.getUint32(4, little)
  const bytes = 8 + 8 * runs
  if (data.byteLength < bytes) {
    data = await view(bytes, record)
  }
  return Array.from({ length: runs }, (_, i) => {
    const start = data.getUint32(8 + 4 * i, little)
    return [start, start + data.getUint32(8 + 4 * (runs + i), little)] as const
  })
}

// Where in the file the record of a sequence starts, by the index: for each a
// byte for the length of its name, the name, and the offset
async function recordOf(
  refName: string,
  sequences: number,
  wide: boolean,
  little: boolean,
  view: (length: number, position: number) => Promise<DataView>,
) {
  const text = new TextDecoder()
  const offsetBytes = wide ? 8 : 4
  let from = 16
  let index = await view(INDEX_BYTES, from)
  let at = 0
  for (let i = 0; i < sequences; i++) {
    // an entry has at most 1 + 255 + 8 bytes
    if (index.byteLength - at < 264 && index.byteLength === INDEX_BYTES) {
      from += at
      at = 0
      index = await view(INDEX_BYTES, from)
    }
    const nameBytes = index.getUint8(at)
    const name = text.decode(
      new Uint8Array(index.buffer, index.byteOffset + at + 1, nameBytes),
    )
    at += 1 + nameBytes
    if (name === refName) {
      return wide
        ? Number(index.getBigUint64(at, little))
        : index.getUint32(at, little)
    }
    at += offsetBytes
  }
  return undefined
}
