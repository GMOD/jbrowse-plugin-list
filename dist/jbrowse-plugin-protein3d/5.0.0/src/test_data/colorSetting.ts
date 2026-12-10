import { expandedColor } from '../ProteinView/color/expandedColor'
import { viewPresets } from '../ProteinView/color/resolve'
import { checkedColorSetting } from '../ProteinView/color/setting'

/** A color setting as the view keeps one, from the settings or a channel alone. */
export function colorSettingOf(color: unknown) {
  return checkedColorSetting(expandedColor(color))
}

/** The members a stand-in parent view answers its structures' color reads with. */
export function colorParentOf(color: unknown) {
  const colorSetting = colorSettingOf(color)
  return { colorSetting, colorPresets: viewPresets(colorSetting) }
}
