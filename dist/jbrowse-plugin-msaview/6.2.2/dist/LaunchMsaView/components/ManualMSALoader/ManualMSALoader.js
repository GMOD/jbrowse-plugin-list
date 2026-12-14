import React, { useState } from 'react';
import { FileSelector } from '@jbrowse/core/ui';
import { getEnv } from '@jbrowse/core/util';
import { openLocation } from '@jbrowse/core/util/io';
import { FormControl, FormControlLabel, Radio, RadioGroup } from '@mui/material';
import { observer } from 'mobx-react';
import { makeStyles } from 'tss-react/mui';
import { useDebounced, useFetch } from '../../../utils/useFetch';
import { useQueryRowName } from '../../useQueryRowName';
import { getLinearGenomeView, getViewTitle } from '../../util';
import LaunchPanelContent from '../LaunchPanelContent';
import PastedAlignmentFields from '../PastedAlignmentFields';
import QueryRowSelector from '../QueryRowSelector';
import SequenceStatusMessage from '../SequenceStatus';
import SubmitCancelActions from '../SubmitCancelActions';
import TranscriptSelector from '../TranscriptSelector';
import { launchConnectedView, useLaunchSubmit } from '../launchConnectedView';
import { useTranscriptSelection } from '../useTranscriptSelection';
/**
 * The chosen file's text, so its query row is found by sequence the way a
 * pasted alignment's is; without it a file launch named no row and never
 * linked to the genome. Debounced because a URL arrives a keystroke at a time.
 */
function useMsaFileText(location) {
    const debounced = useDebounced(location, 500);
    const { data, error, isLoading } = useFetch(debounced ? [JSON.stringify(debounced), 'msa-file-text'] : null, () => openLocation(debounced).readFile('utf8'));
    return {
        text: data ?? '',
        error,
        isLoading: isLoading || debounced !== location,
    };
}
const useStyles = makeStyles()({
    inputContainer: {
        marginBottom: 30,
    },
    fileContainer: {
        maxWidth: 500,
    },
});
const ManualMSALoader = observer(function ManualMSALoader({ model, feature, handleClose, preferredTranscriptId, }) {
    const view = getLinearGenomeView(model);
    const { rootModel } = getEnv(model).pluginManager;
    const { classes } = useStyles();
    const { launchError, submit } = useLaunchSubmit(handleClose);
    const [inputMethod, setInputMethod] = useState('file');
    const [msaText, setMsaText] = useState('');
    const [treeText, setTreeText] = useState('');
    const [msaFileLocation, setMsaFileLocation] = useState();
    const [treeFileLocation, setTreeFileLocation] = useState();
    const transcriptSelection = useTranscriptSelection({
        feature,
        view,
        preferredTranscriptId,
    });
    const { selectedTranscript, proteinSequence, error, sequenceStatus } = transcriptSelection;
    const msaFile = useMsaFileText(inputMethod === 'file' ? msaFileLocation : undefined);
    const queryRow = useQueryRowName(inputMethod === 'file' ? msaFile.text : msaText, proteinSequence);
    const e = launchError ?? error ?? msaFile.error;
    return (React.createElement(React.Fragment, null,
        React.createElement(LaunchPanelContent, { error: e },
            React.createElement(FormControl, { component: "fieldset" },
                React.createElement(RadioGroup, { row: true, value: inputMethod, onChange: event => {
                        setInputMethod(event.target.value);
                    } },
                    React.createElement(FormControlLabel, { value: "file", control: React.createElement(Radio, null), label: "Open files" }),
                    React.createElement(FormControlLabel, { value: "text", control: React.createElement(Radio, null), label: "Paste text" }))),
            React.createElement("div", { className: classes.inputContainer }, inputMethod === 'file' ? (React.createElement("div", { className: classes.fileContainer },
                React.createElement(FileSelector, { name: "MSA File .aln (Clustal), .fa/.mfa (aligned FASTA), .stock (Stockholm), etc)", inline: true, location: msaFileLocation, setLocation: setMsaFileLocation, rootModel: rootModel }),
                React.createElement(FileSelector, { name: "Tree file .nh (Newick) or .asn (NCBI COBALT ASN.1)", inline: true, location: treeFileLocation, setLocation: setTreeFileLocation, rootModel: rootModel }))) : (React.createElement(PastedAlignmentFields, { msaText: msaText, setMsaText: setMsaText, treeText: treeText, setTreeText: setTreeText }))),
            React.createElement(TranscriptSelector, { feature: feature, ...transcriptSelection }),
            React.createElement(QueryRowSelector, { ...queryRow, sequenceStatus: sequenceStatus })),
        React.createElement(SubmitCancelActions, { model: model, hint: React.createElement(SequenceStatusMessage, { status: sequenceStatus }), submitDisabled: !selectedTranscript ||
                sequenceStatus === 'loading' ||
                (inputMethod === 'file' && (!msaFileLocation || msaFile.isLoading)) ||
                (inputMethod === 'text' && !msaText.trim()), onSubmit: placement => {
                if (selectedTranscript) {
                    submit(() => launchConnectedView({
                        view,
                        feature: selectedTranscript,
                        placement,
                        displayName: getViewTitle(feature, selectedTranscript),
                        querySeqName: queryRow.querySeqName,
                        querySeqOffset: queryRow.querySeqOffset,
                        ...(inputMethod === 'file'
                            ? {
                                msaFilehandle: msaFileLocation,
                                treeFilehandle: treeFileLocation,
                            }
                            : { data: { msa: msaText, tree: treeText } }),
                    }));
                }
            }, onCancel: handleClose })));
});
export default ManualMSALoader;
