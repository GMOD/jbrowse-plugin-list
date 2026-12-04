import { liftColor } from '../ProteinView/color/liftColor'
import { viewPresets } from '../ProteinView/color/resolve'
import { checkedColorSetting } from '../ProteinView/color/setting'

/** A color setting as the view keeps one, from either spelling. */
export function colorSettingOf(color: unknown) {
  return checkedColorSetting(liftColor(color))
}

/** The members a stand-in parent view answers its structures' color reads with. */
export function colorParentOf(color: unknown) {
  const colorSetting = colorSettingOf(color)
  return { colorSetting, colorPresets: viewPresets(colorSetting) }
}
