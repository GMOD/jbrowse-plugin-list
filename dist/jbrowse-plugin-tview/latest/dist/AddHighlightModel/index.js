import React from 'react';
import { getSession } from '@jbrowse/core/util';
import { isTView } from '../TViewPanel/isTView';
import MsaToGenomeHighlight from './MsaToGenomeHighlight';
export default function AddHighlightComponentsModelF(pluginManager) {
    pluginManager.contributeToExtensionPoint('LinearGenomeView-TracksContainerComponent', ({ model }) => getSession(model).views.some(v => isTView(v) && v.connectedViewId === model.id) ? (React.createElement(MsaToGenomeHighlight, { key: "tview_highlights", model: model })) : undefined);
}
//# sourceMappingURL=index.js.map