import assert from 'node:assert/strict'
import { test } from 'node:test'

import { generateManifest } from './generate-plugins.ts'
import { changedPackages, describeChanges } from './published.ts'
import type { BuiltVersion, SourcePlugin } from './manifest-types.ts'

const source: SourcePlugin = {
  name: 'A',
  packageName: 'a',
  authors: [],
  description: '',
  location: '',
  license: 'MIT',
  umdPath: 'dist/a.js',
}

function build(pluginVersion: string, jbrowseRange = '*'): BuiltVersion {
  return { pluginVersion, jbrowseRange, url: pluginVersion, integrity: 'x' }
}

function manifest(versions: BuiltVersion[], plugin = source) {
  return generateManifest([plugin], new Map([[plugin.packageName, versions]]))
}

const live = manifest([build('1.0.0')])

test('an unchanged store needs no boot and describes nothing', () => {
  assert.equal(changedPackages(manifest([build('1.0.0')]), live).size, 0)
  assert.deepEqual(describeChanges(manifest([build('1.0.0')]), live), [])
})

test('a new version, and a rollback to an old one, are booted', () => {
  assert.ok(changedPackages(manifest([build('1.1.0')]), live).has('a'))
  assert.ok(changedPackages(manifest([build('0.9.0')]), live).has('a'))
})

test('a widened range is booted though the version did not move', () => {
  const narrow = manifest([build('1.0.0', '>=5.0.0')])
  assert.ok(changedPackages(live, narrow).has('a'))
})

test('a metadata edit is reported but not booted', () => {
  const next = manifest([build('1.0.0')], { ...source, description: 'new' })
  assert.equal(changedPackages(next, live).size, 0)
  assert.deepEqual(describeChanges(next, live), ['a: metadata only'])
})

test('added and removed plugins are both described', () => {
  const next = manifest([build('2.0.0')], { ...source, packageName: 'b' })
  assert.deepEqual(describeChanges(next, live), ['b: new, 2.0.0', 'a: removed'])
})

test('the top-level url is the newest by semver, not by position', () => {
  const { plugins } = manifest([build('1.10.0'), build('1.9.0')])
  assert.equal(plugins[0].url, '1.10.0')
})

test('a plugin with no build, a bad range and a shared name are refused', () => {
  assert.throws(() => generateManifest([source], new Map()), /no build/)
  assert.throws(() => manifest([build('1.0.0', 'nope')]), /invalid jbrowse/)
  const twin = { ...source, packageName: 'b' }
  const builds = new Map(['a', 'b'].map(p => [p, [build('1.0.0')]]))
  assert.throws(() => generateManifest([source, twin], builds), /unique/)
})
