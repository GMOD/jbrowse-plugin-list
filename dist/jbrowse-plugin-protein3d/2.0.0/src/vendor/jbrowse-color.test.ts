import { createHash } from 'crypto'
import fs from 'fs'
import path from 'path'

const DIR = path.join(import.meta.dirname, 'jbrowse-color')

const STAMP =
  /^\/\/ Copied by scripts\/sync-host-color\.mjs from jbrowse-components ([0-9a-f]{40})\n\/\/ .*\n\/\/ sha256 ([0-9a-f]{64}) of what follows; edit the host and re-sync\.\n\n/

const files = fs.readdirSync(DIR).filter(file => file.endsWith('.ts'))

function stampOf(file: string) {
  const text = fs.readFileSync(path.join(DIR, file), 'utf8')
  const stamp = STAMP.exec(text)
  return {
    commit: stamp?.[1],
    sha256: stamp?.[2],
    content: stamp ? text.slice(stamp[0].length) : text,
  }
}

describe('the vendored host colour code', () => {
  it.each(files)('- %s is what its stamp says it is', file => {
    const { sha256, content } = stampOf(file)
    expect(createHash('sha256').update(content).digest('hex')).toBe(sha256)
  })

  it('- comes from one host commit', () => {
    const commits = new Set(files.map(file => stampOf(file).commit))
    expect([...commits]).toHaveLength(1)
    expect([...commits][0]).toMatch(/^[0-9a-f]{40}$/)
  })
})
