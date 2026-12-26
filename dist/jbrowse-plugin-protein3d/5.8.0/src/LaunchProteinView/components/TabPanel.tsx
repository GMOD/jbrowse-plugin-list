import React, { useState } from 'react'

import { observer } from 'mobx-react'
import { makeStyles } from 'tss-react/mui'

const useStyles = makeStyles()({
  // shrinks to what the dialog's paper leaves below the tabs and hands that
  // height to the tab's own column; only while shown, since a class's display
  // would override the `hidden` attribute
  panel: {
    '&:not([hidden])': {
      display: 'flex',
      flexDirection: 'column',
      minHeight: 0,
    },
  },
})

/** The ids that tie a tab to its panel, for a screen reader to follow */
export function tabA11yProps(idPrefix: string, index: number) {
  return {
    id: `${idPrefix}-tab-${index}`,
    'aria-controls': `${idPrefix}-panel-${index}`,
  }
}

// A panel mounts the first time its tab is selected and stays mounted after,
// hidden via the `hidden` attribute. Mounting lazily keeps a tab's fetches
// (PDBe, AlphaFold, molstar parsing) from firing for a tab nobody opened;
// staying mounted preserves its in-progress work across tab switches.
const TabPanel = observer(function TabPanel({
  children,
  value,
  index,
  idPrefix,
}: {
  children?: React.ReactNode
  index: number
  value: number
  idPrefix: string
}) {
  const { classes } = useStyles()
  const active = value === index
  const [visited, setVisited] = useState(active)
  if (active && !visited) {
    setVisited(true)
  }
  const { id, 'aria-controls': panelId } = tabA11yProps(idPrefix, index)
  return (
    <div
      role="tabpanel"
      hidden={!active}
      className={classes.panel}
      id={panelId}
      aria-labelledby={id}
    >
      {visited ? children : null}
    </div>
  )
})

export default TabPanel
