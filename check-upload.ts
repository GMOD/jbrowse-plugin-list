#!/usr/bin/env node
//
// The two checks upload.sh makes around the copy to S3:
//
//   node check-upload.ts staged   # dist/ holds the builds v2_plugins.json names
//   node check-upload.ts served   # S3 holds everything v2_plugins.json names
//
// dist/ is gitignored, so a `git pull` moves the manifest and leaves the staged
// builds behind. Uploading that pair would put an older `latest/` back live.

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

import { REHOST_BASE } from './manifest-types.ts'
import { newestVersion, STORE_ORIGIN, type V2Manifest } from './published.ts'

const dir = import.meta.dirname
const distDir = path.join(dir, 'dist')
const { plugins } = JSON.parse(
  fs.readFileSync(path.join(dir, 'v2_plugins.json'), 'utf8'),
) as V2Manifest

function stagedProblems() {
  const byPackage = new Map(plugins.map(p => [p.packageName, p]))
  const staged = fs
    .globSync(['*/latest/package.json', '@*/*/latest/package.json'], {
      cwd: distDir,
    })
    .map(file => ({
      packageName: file.replace(/\/latest\/package\.json$/, ''),
      version: (
        JSON.parse(fs.readFileSync(path.join(distDir, file), 'utf8')) as {
          version: string
        }
      ).version,
    }))
  return staged.length === 0
    ? ['dist/ is empty']
    : staged.flatMap(({ packageName, version }) => {
        const plugin = byPackage.get(packageName)
        const expected = plugin && newestVersion(plugin.versions).pluginVersion
        return version === expected
          ? []
          : [
              `dist/${packageName}/latest is ${version}, the manifest says ${expected ?? 'nothing'}`,
            ]
      })
}

async function urlProblem(url: string, integrity?: string) {
  const { origin } = new URL(REHOST_BASE)
  const response = await fetch(url.replace(`${origin}/`, STORE_ORIGIN))
  if (!response.ok) {
    return [`${url} returned ${response.status}`]
  }
  const body = Buffer.from(await response.arrayBuffer())
  const actual = `sha384-${crypto.createHash('sha384').update(body).digest('base64')}`
  return integrity !== undefined && integrity !== actual
    ? [`${url} is ${actual}, the manifest says ${integrity}`]
    : []
}

async function servedProblems() {
  const checks = plugins.flatMap(({ versions, latestUrl }) => [
    urlProblem(latestUrl),
    ...versions.map(v => urlProblem(v.esmUrl ?? v.url ?? '', v.integrity)),
  ])
  return (await Promise.all(checks)).flat()
}

const mode = process.argv[2]
if (mode !== 'staged' && mode !== 'served') {
  throw new Error('usage: node check-upload.ts staged|served')
}
const problems = mode === 'staged' ? stagedProblems() : await servedProblems()
if (problems.length > 0) {
  console.error(
    `${problems.map(p => `  ${p}`).join('\n')}\n` +
      (mode === 'staged'
        ? 'Nothing uploaded. Run `pnpm dep`, which stages and boots them first.'
        : 'The manifest was not uploaded, so the store still lists the previous versions.'),
  )
  process.exit(1)
}
