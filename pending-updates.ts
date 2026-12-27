#!/usr/bin/env node
// Prints what publishing v2_plugins.json would change, as a markdown list, or
// nothing when the store already matches it.

import fs from 'fs'
import path from 'path'

import {
  describeChanges,
  fetchPublished,
  type V2Manifest,
} from './published.ts'

const next = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'v2_plugins.json'), 'utf8'),
) as V2Manifest
for (const change of describeChanges(next, await fetchPublished())) {
  console.log(`- ${change}`)
}
