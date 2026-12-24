import React from 'react';
import type { QueryRowMatch } from '../detectQueryRow';
import type { SequenceStatus } from './SequenceStatus';
/**
 * Which MSA row corresponds to the selected transcript. Clicking and hovering in
 * the alignment reach the genome only through this name, and a wrong one fails
 * silently -- the view opens, renders, and never navigates -- so the field fills
 * itself in from the pasted alignment and offers that alignment's own row names
 * rather than a free text box the user can typo.
 */
declare const QueryRowSelector: ({ names, detected, rowMatch, querySeqName, setQuerySeqName, sequenceStatus, }: {
    names: string[];
    detected?: QueryRowMatch;
    /** how the row in use matches the protein, undefined when it does not */
    rowMatch?: QueryRowMatch;
    querySeqName: string;
    setQuerySeqName: (arg: string) => void;
    sequenceStatus: SequenceStatus;
}) => React.JSX.Element;
export default QueryRowSelector;
