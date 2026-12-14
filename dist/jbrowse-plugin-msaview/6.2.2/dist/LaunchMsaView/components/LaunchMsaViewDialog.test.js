// @vitest-environment jsdom
import React from 'react';
import { SimpleFeature } from '@jbrowse/core/util';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import LaunchMsaViewDialog from './LaunchMsaViewDialog';
vi.mock('@jbrowse/core/util', async (importOriginal) => ({
    ...(await importOriginal()),
    getSession: () => ({ jbrowse: {} }),
}));
vi.mock('../util', () => ({ getLinearGenomeView: () => undefined }));
const site = vi.hoisted(() => {
    const datasets = [];
    return { datasets };
});
vi.mock('./PreLoadedMSA/types', () => ({
    readMsaDatasets: () => (site.datasets.length ? site.datasets : undefined),
}));
vi.mock('./transcriptChoice', () => ({
    TranscriptChoiceProvider: ({ children }) => children,
}));
vi.mock('./OrthologQuery/OrthologPanel', () => ({ default: () => null }));
vi.mock('./BlastQuery/BlastPanel', () => ({ default: () => null }));
vi.mock('./PreLoadedMSA/PreLoadedMSADataPanel', () => ({
    default: () => null,
}));
vi.mock('./ManualMSALoader/ManualMSALoader', () => ({ default: () => null }));
afterEach(() => {
    cleanup();
});
const feature = new SimpleFeature({
    uniqueId: 'gene1',
    refName: 'chr1',
    start: 0,
    end: 180,
});
const model = {};
function selectedTab() {
    render(React.createElement(LaunchMsaViewDialog, { handleClose: () => { }, feature: feature, model: model }));
    return screen.getByRole('tab', { selected: true }).textContent;
}
test('opens on the pre-loaded datasets where the site configures some', () => {
    site.datasets = [{ datasetId: 'd1' }];
    expect(selectedTab()).toBe('Pre-loaded MSA datasets');
});
test('opens on orthologs where the site configures no datasets', () => {
    site.datasets = [];
    expect(selectedTab()).toBe('Orthologs');
});
