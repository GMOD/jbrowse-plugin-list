#!/usr/bin/env node
//
// Resolves plugins.json against npm, stages every build it names in dist/, and
// writes the manifest that publishes them:
//
//   dist/<packageName>/<version>/   what store installs name
//   dist/<packageName>/latest/      a copy of the newest, what configs name
//   v2_plugins.json                 the store listing
//   tarball-integrity.json          npm's hash of each tarball staged
//
// dist/ is disposable: it is emptied and refetched on every run, so nothing a
// failed run or a failed verify left behind can reach an upload.
//
// Usage:
//   node download-plugins-npm-api.ts [packageName...]   # default: all of them

import fs from 'fs'
import path from 'path'

import { compareVersions } from 'compare-versions'

import { generateManifest } from './generate-plugins.ts'
import {
  bundleOf,
  latestRange,
  rehostedUrl,
  subresourceIntegrity,
} from './manifest-types.ts'
import {
  downloadVersion,
  fetchPackageMetadata,
  type NpmPackageMetadata,
} from './npm-fetch.ts'
import { describeChanges, fetchPublished, newestVersion } from './published.ts'
import type {
  BuiltVersion,
  SourceManifest,
  SourcePlugin,
  SourceVersion,
} from './manifest-types.ts'

const dir = import.meta.dirname
const outputDir = path.join(dir, 'dist')
const v2Path = path.join(dir, 'v2_plugins.json')
const integrityPath = path.join(dir, 'tarball-integrity.json')

function readJson<T>(file: string) {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T
}

function writeJson(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

const { plugins } = readJson<SourceManifest>(path.join(dir, 'plugins.json'))
const only = new Set(process.argv.slice(2))
const unknown = [...only].filter(
  name => !plugins.some(p => p.packageName === name),
)
if (unknown.length > 0) {
  throw new Error(`not in plugins.json: ${unknown.join(', ')}`)
}

const published = await fetchPublished()
const publishedVersions = new Map(
  published.plugins.map(p => [p.packageName, p.versions]),
)
const knownIntegrity = readJson<Record<string, string>>(integrityPath)
const integrity: Record<string, string> = {}

function isPinned(plugin: SourcePlugin) {
  return plugin.versions !== undefined && plugin.versions.length > 0
}

// Explicit pins when declared, otherwise the single npm `latest`.
function resolveTargetVersions(
  plugin: SourcePlugin,
  metadata: NpmPackageMetadata,
): SourceVersion[] {
  if (plugin.versions && plugin.versions.length > 0) {
    return plugin.versions
  }
  const pluginVersion = metadata['dist-tags'].latest
  const live = publishedVersions.get(plugin.packageName)
  const liveVersion = live && newestVersion(live).pluginVersion
  if (liveVersion && compareVersions(pluginVersion, liveVersion) < 0) {
    throw new Error(
      `npm latest is ${pluginVersion}, older than the published ${liveVersion}; pin \`versions\` to roll back`,
    )
  }
  return [{ pluginVersion, jbrowseRange: latestRange(plugin) }]
}

async function buildVersion(
  plugin: SourcePlugin,
  { pluginVersion, jbrowseRange }: SourceVersion,
  metadata: NpmPackageMetadata,
): Promise<BuiltVersion> {
  const { packageName } = plugin
  const bundle = bundleOf(plugin)
  const versionDir = path.join(outputDir, packageName, pluginVersion)
  const label = `${packageName}@${pluginVersion}`

  const release = metadata.versions[pluginVersion]
  if (!release) {
    throw new Error(`version ${pluginVersion} is not on npm`)
  }
  const known = knownIntegrity[label]
  if (known !== undefined && known !== release.dist.integrity) {
    throw new Error(
      `${label} was published here as ${known}, npm now serves ${release.dist.integrity}`,
    )
  }
  await downloadVersion(release, versionDir, bundle.path, label)
  integrity[label] = release.dist.integrity
  console.log(`✓ ${label}`)

  const url = rehostedUrl(packageName, pluginVersion, bundle.path)
  return {
    pluginVersion,
    jbrowseRange,
    ...(bundle.kind === 'esm'
      ? { esmUrl: url }
      : {
          url,
          integrity: subresourceIntegrity(path.join(versionDir, bundle.path)),
        }),
  }
}

// A 4.x host opening a jb2hubs config loads an ESM-only plugin's last UMD from
// `latest/`, which the upload replaces if a later release carries a file of
// that name (ADR 0009)
function assertEsmCarriesNoUmd(plugin: SourcePlugin, version: string) {
  const umd =
    bundleOf(plugin).kind === 'esm'
      ? fs
          .readdirSync(path.join(outputDir, plugin.packageName, version), {
            recursive: true,
            encoding: 'utf8',
          })
          .filter(file => /\.umd\.(.+\.)?js$/.test(file))
      : []
  if (umd.length > 0) {
    throw new Error(
      `${plugin.packageName}@${version} is an ES module entry that carries ${umd.join(', ')}: promoting it would replace the UMD build 4.x hosts load from latest/`,
    )
  }
}

async function stage(plugin: SourcePlugin) {
  const { packageName } = plugin
  const metadata = await fetchPackageMetadata(packageName)
  const versions: BuiltVersion[] = []
  for (const target of resolveTargetVersions(plugin, metadata)) {
    versions.push(await buildVersion(plugin, target, metadata))
  }
  const newest = newestVersion(versions).pluginVersion
  assertEsmCarriesNoUmd(plugin, newest)
  fs.cpSync(
    path.join(outputDir, packageName, newest),
    path.join(outputDir, packageName, 'latest'),
    { recursive: true },
  )
  return versions
}

fs.rmSync(outputDir, { recursive: true, force: true })

const builds = new Map<string, BuiltVersion[]>()
const fatal: string[] = []
const kept: string[] = []
// Serial on purpose, to avoid hammering the registry
for (const plugin of plugins) {
  const { packageName } = plugin
  const live = publishedVersions.get(packageName)
  if (only.size > 0 && !only.has(packageName)) {
    if (live) {
      builds.set(packageName, live)
    } else {
      fatal.push(`${packageName}: never published, and not selected`)
    }
    continue
  }
  try {
    builds.set(packageName, await stage(plugin))
  } catch (error) {
    const message = `${packageName}: ${error instanceof Error ? error.message : String(error)}`
    console.error(`✗ ${message}`)
    // Nothing half-staged may be uploaded beside the version being kept
    fs.rmSync(path.join(outputDir, packageName), {
      recursive: true,
      force: true,
    })
    // Keeping the live version costs the store nothing when the entry tracks
    // npm latest (ADR 0004). A pin is someone asking for exactly that version,
    // most likely to get off the live one, so keeping the live one is a failed
    // rollback.
    if (live && !isPinned(plugin)) {
      builds.set(packageName, live)
      kept.push(message)
    } else {
      fatal.push(message)
    }
  }
}

if (fatal.length > 0) {
  console.error(
    `\nNothing written. These have no version to fall back on, or pin one that could not be staged:\n${fatal.map(m => `  ${m}`).join('\n')}`,
  )
  process.exit(1)
}

// A version kept from the live store was not refetched, so its hash carries over
for (const [packageName, versions] of builds) {
  for (const { pluginVersion } of versions) {
    const label = `${packageName}@${pluginVersion}`
    if (integrity[label] === undefined && knownIntegrity[label]) {
      integrity[label] = knownIntegrity[label]
    }
  }
}

const next = generateManifest(plugins, builds)
writeJson(v2Path, next)
writeJson(
  integrityPath,
  Object.fromEntries(
    Object.entries(integrity).sort(([a], [b]) => (a < b ? -1 : 1)),
  ),
)

if (kept.length > 0) {
  console.error(
    `\nKept at the published version:\n${kept.map(m => `  ${m}`).join('\n')}`,
  )
}
const changes = describeChanges(next, published)
console.log(
  changes.length > 0
    ? `\nPublishing would change:\n${changes.map(c => `  ${c}`).join('\n')}`
    : '\nThe store is up to date.',
)
