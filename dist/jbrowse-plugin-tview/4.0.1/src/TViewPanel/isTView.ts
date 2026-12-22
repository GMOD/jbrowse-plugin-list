import type { JBrowsePluginTViewModel } from './model'

// apart from model.ts, whose react-msaview the plugin's entry leaves in a chunk
export function isTView(view: {
  type: string
}): view is JBrowsePluginTViewModel {
  return view.type === 'TView'
}
