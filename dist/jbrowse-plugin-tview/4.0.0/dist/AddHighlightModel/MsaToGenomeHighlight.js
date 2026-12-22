import React from 'react';
import { getSession } from '@jbrowse/core/util';
import { observer } from 'mobx-react';
import { isTView } from '../TViewPanel/isTView';
import Highlight from './Highlight';
const MsaToGenomeHighlight = observer(function MsaToGenomeHighlight2({ model, }) {
    const { views } = getSession(model);
    const connected = views
        .filter(isTView)
        .filter(v => v.connectedViewId === model.id);
    const highlights = connected.flatMap(v => v.connectedHighlights);
    const landmarks = connected.flatMap(v => v.markGenomeView ? v.loadedLandmarks : []);
    return (React.createElement(React.Fragment, null,
        landmarks.map(r => (React.createElement(Highlight, { key: `landmark:${r.refName}:${r.start}:${r.color}`, model: model, ...r }))),
        highlights.map(r => (React.createElement(Highlight, { key: `${r.refName}:${r.start}`, model: model, ...r })))));
});
export default MsaToGenomeHighlight;
//# sourceMappingURL=MsaToGenomeHighlight.js.map