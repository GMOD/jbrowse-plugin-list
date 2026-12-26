import { PROTEIN_COLOR_THEME_PROVIDERS } from './color/proteinColorTheme'

import type { PluginContext } from 'molstar/lib/mol-plugin/context'

export function registerColorThemes(plugin: PluginContext) {
  const registry = plugin.representation.structure.themes.colorThemeRegistry
  for (const provider of PROTEIN_COLOR_THEME_PROVIDERS) {
    registry.add(provider)
  }
}
