import { lazy } from 'react';
import ViewType from '@jbrowse/core/pluggableElementTypes/ViewType';
// lazies
const TViewPanel = lazy(() => import('./components/TViewPanel'));
export default function TViewF(pluginManager) {
    pluginManager.addViewType(() => {
        return new ViewType({
            name: 'TView',
            // a thunk, so react-msaview loads with the first view rather than with
            // the plugin; addView refuses the type until then, hence launchView
            stateModel: () => import('./model').then(m => m.default()),
            ReactComponent: TViewPanel,
        });
    });
}
//# sourceMappingURL=index.js.map