// Shared npm tarball fetching, used by the publish pipeline
// (download-plugins-npm-api.ts) and by the on-demand single-version fetch
// (fetch-version.ts). Kept in its own module because importing from the
// pipeline script would run the whole pipeline as a side effect.

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { extract } from 'tar'

export interface NpmRelease {
  dist: { tarball: string; integrity: string }
}

export interface NpmPackageMetadata {
  'dist-tags': { latest: string }
  versions: Record<string, NpmRelease>
}

export async function fetchPackageMetadata(
  packageName: string,
): Promise<NpmPackageMetadata> {
  const response = await fetch(`https://registry.npmjs.org/${packageName}`)
  if (!response.ok) {
    throw new Error(
      `Failed to fetch package metadata: ${response.status} ${response.statusText}`,
    )
  }
  return response.json() as Promise<NpmPackageMetadata>
}

// Extracts a release into versionDir, once its bytes match the hash npm
// published for them. Files land in a `.partial` sibling that is renamed into
// place only when the bundle is confirmed present, so a versionDir is either
// absent or a complete package.
export async function downloadVersion(
  { dist }: NpmRelease,
  versionDir: string,
  bundlePath: string | undefined,
  label: string,
): Promise<void> {
  const response = await fetch(dist.tarball)
  if (!response.ok) {
    throw new Error(
      `Failed to download tarball: ${response.status} ${response.statusText}`,
    )
  }
  const tarball = Buffer.from(await response.arrayBuffer())
  const actual = `sha512-${crypto.createHash('sha512').update(tarball).digest('base64')}`
  if (actual !== dist.integrity) {
    throw new Error(
      `${label}: tarball is ${actual}, npm published ${dist.integrity}`,
    )
  }

  const partialDir = `${versionDir}.partial`
  fs.rmSync(partialDir, { recursive: true, force: true })
  fs.mkdirSync(partialDir, { recursive: true })
  // tar auto-detects the gzip; strip:1 drops npm's leading `package/` segment.
  await extract({ input: tarball, cwd: partialDir, strip: 1 })
  if (
    bundlePath !== undefined &&
    !fs.existsSync(path.join(partialDir, bundlePath))
  ) {
    fs.rmSync(partialDir, { recursive: true, force: true })
    throw new Error(`${label}: "${bundlePath}" not found in package`)
  }
  fs.rmSync(versionDir, { recursive: true, force: true })
  fs.renameSync(partialDir, versionDir)
}
