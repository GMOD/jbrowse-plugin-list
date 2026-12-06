/**
 * Groups each sample's reads by the alleles they share, so the rows of one
 * haplotype sit together instead of interleaving with the other's.
 *
 * A site is a position in the window where a sample's reads disagree too often
 * for read error: a base, a deletion, or an insertion some reads have and others
 * lack. At a tandem array the site is the copy count, split between the alleles
 * the reads call. Reads join the group whose allele counts they contradict
 * least, a site counting for more the more bases its event spans. No ploidy is
 * assumed, since a trio band, a tumour and the X each want a different one.
 */
import { alleleModes } from './alleleModes';
import { ABSENT, SPANNED_GAP } from './readLayout';
const MIN_SITE_FRACTION = 0.25;
const MIN_SITE_READS = 2;
const MIN_SITE_DEPTH = 0.5;
const MAX_DISTANCE = 0.3;
const MIN_GROUP_FRACTION = 0.15;
const UNKNOWN = -1;
export const REFERENCE_ALLELE = 'reference';
const REFERENCE_COLOR = '#9e9e9e';
const ALLELE_COLORS = ['#8c564b', '#17becf', '#bcbd22', '#e377c2'];
export const insertionEvent = (pos) => `insertion:${pos}`;
export const arrayEvent = (array) => `array:${array.start}`;
function charAt(read, pos) {
    const i = pos - read.start;
    return i >= 0 && i < read.refChars.length ? read.refChars[i] : ABSENT;
}
function spansSlot(read, pos) {
    return (read.insertions.has(pos) ||
        (charAt(read, pos) !== ABSENT && charAt(read, pos - 1) !== ABSENT));
}
function isVariant(alt, depth) {
    const minor = Math.min(alt, depth - alt);
    return minor >= MIN_SITE_READS && minor >= MIN_SITE_FRACTION * depth;
}
function isInformative(states) {
    let alt = 0;
    for (const state of states.values()) {
        alt += state;
    }
    return isVariant(alt, states.size);
}
const insertedLength = (ins) => ins.replaceAll(SPANNED_GAP, '').length;
function commonestLength(lengths) {
    const counts = new Map();
    for (const length of lengths) {
        counts.set(length, (counts.get(length) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
}
function insertionSites(reads, skip) {
    const lengthsAt = new Map();
    for (const read of reads) {
        for (const [pos, ins] of read.insertions) {
            const length = insertedLength(ins);
            if (length > 0 && !skip(pos)) {
                const lengths = lengthsAt.get(pos) ?? [];
                lengths.push(length);
                lengthsAt.set(pos, lengths);
            }
        }
    }
    return [...lengthsAt].map(([pos, lengths]) => {
        const typical = commonestLength(lengths);
        const states = new Map();
        for (const read of reads) {
            if (spansSlot(read, pos)) {
                const length = insertedLength(read.insertions.get(pos) ?? '');
                states.set(read.name, 2 * length >= typical ? 1 : 0);
            }
        }
        return {
            bp: typical,
            pos,
            states,
            at: insertionEvent(pos),
            describe: state => (state === 1 ? `+${typical}bp` : REFERENCE_ALLELE),
        };
    });
}
/**
 * A site per position and non-reference base or deletion reads have there.
 * Without a reference row the commonest character stands in for it.
 */
function baseSites(reads, reference, skip, window) {
    const charsAt = new Map();
    for (const read of reads) {
        const from = Math.max(0, window.start - read.start);
        const to = Math.min(read.refChars.length, window.end - read.start);
        for (let i = from; i < to; i++) {
            const char = read.refChars[i];
            const pos = read.start + i;
            if (char !== ABSENT && !skip(pos)) {
                const counts = charsAt.get(pos) ?? new Map();
                counts.set(char, (counts.get(char) ?? 0) + 1);
                charsAt.set(pos, counts);
            }
        }
    }
    const sites = [];
    for (const [pos, counts] of charsAt) {
        const depth = [...counts.values()].reduce((a, b) => a + b, 0);
        const ref = reference
            ? charAt(reference, pos)
            : [...counts].sort((a, b) => b[1] - a[1])[0][0];
        for (const [alt, count] of counts) {
            if (alt !== ref && isVariant(count, depth)) {
                const states = new Map();
                for (const read of reads) {
                    const char = charAt(read, pos);
                    if (char !== ABSENT) {
                        states.set(read.name, char === alt ? 1 : 0);
                    }
                }
                sites.push({
                    bp: 1,
                    pos,
                    states,
                    at: `base:${pos}`,
                    describe: state => state === 0
                        ? REFERENCE_ALLELE
                        : alt === SPANNED_GAP
                            ? `deletion at ${(pos + 1).toLocaleString('en-US')}`
                            : `${alt} at ${(pos + 1).toLocaleString('en-US')}`,
                });
            }
        }
    }
    return sites;
}
/**
 * A site per boundary between two copy counts the sample's reads call as
 * alleles, each read above or below the midpoint between them
 */
function arraySites(reads, arrays, reference) {
    return arrays.flatMap(array => {
        const referenceCopies = reference && array.copiesByName.get(reference.name);
        const describe = (_state, members) => {
            const copies = commonestLength(members.flatMap(name => {
                const c = array.copiesByName.get(name);
                return c === undefined ? [] : [c];
            }));
            return copies === referenceCopies ? REFERENCE_ALLELE : `${copies} copies`;
        };
        const copies = reads.flatMap(read => {
            const c = array.copiesByName.get(read.name);
            return c === undefined ? [] : [c];
        });
        const modes = alleleModes(copies).map(mode => mode.value);
        return modes.slice(1).map((upper, i) => {
            const lower = modes[i];
            const states = new Map();
            for (const read of reads) {
                const c = array.copiesByName.get(read.name);
                if (c !== undefined) {
                    states.set(read.name, 2 * c > lower + upper ? 1 : 0);
                }
            }
            return {
                bp: (upper - lower) * array.period,
                pos: array.start,
                states,
                at: arrayEvent(array),
                describe,
            };
        });
    });
}
function distance(vector, group, weights) {
    let overlap = 0;
    let mismatch = 0;
    for (let i = 0; i < vector.length; i++) {
        const state = vector[i];
        const [ref, alt] = group.counts[i];
        if (state !== UNKNOWN && ref + alt > 0) {
            overlap += weights[i];
            mismatch += (weights[i] * (state === 1 ? ref : alt)) / (ref + alt);
        }
    }
    return overlap ? mismatch / overlap : Infinity;
}
function newGroup(sites) {
    return {
        counts: Array.from({ length: sites }, () => [0, 0]),
        members: [],
    };
}
function add(group, name, vector) {
    group.members.push(name);
    for (let i = 0; i < vector.length; i++) {
        const counts = group.counts[i];
        if (vector[i] === 1) {
            counts[1]++;
        }
        else if (vector[i] === 0) {
            counts[0]++;
        }
    }
}
function nearest(vector, groups, weights) {
    return groups.reduce((best, group) => {
        const d = distance(vector, group, weights);
        return d < best.distance ? { group, distance: d } : best;
    }, { distance: Infinity });
}
/**
 * Compares the alleles two groups carry, heaviest site first and alt before
 * ref, so groups come in the same order in every band: the one with an
 * insertion above the one without.
 */
function compareGroups(a, b) {
    const mode = ([ref, alt]) => ref + alt === 0 ? 2 : alt > ref ? 0 : 1;
    const differing = a.counts.findIndex((counts, i) => mode(counts) !== mode(b.counts[i]));
    return differing === -1
        ? b.members.length - a.members.length
        : mode(a.counts[differing]) - mode(b.counts[differing]);
}
/** the sites enough of `reads` span and disagree at, heaviest first */
function variantSites(reads, reference, arrays, window) {
    const skip = (pos) => pos < window.start ||
        pos >= window.end ||
        arrays.some(array => pos >= array.start && pos <= array.end);
    return [
        ...arraySites(reads, arrays, reference),
        ...insertionSites(reads, skip),
        ...baseSites(reads, reference, skip, window),
    ]
        .filter(site => site.states.size >= MIN_SITE_DEPTH * reads.length &&
        isInformative(site.states))
        .sort((a, b) => b.bp - a.bp || a.pos - b.pos);
}
function clusterSample(reads, reference, arrays, window) {
    const sites = variantSites(reads, reference, arrays, window);
    const weights = sites.map(site => 1 + Math.log2(site.bp));
    const vectors = new Map(reads.map(read => [
        read.name,
        sites.map(site => site.states.get(read.name) ?? UNKNOWN),
    ]));
    const known = new Map([...vectors].map(([name, v]) => [
        name,
        v.filter(state => state !== UNKNOWN).length,
    ]));
    const informative = reads
        .map(read => read.name)
        .filter(name => known.get(name) > 0)
        .sort((a, b) => known.get(b) - known.get(a));
    const seeds = [];
    for (const name of informative) {
        const vector = vectors.get(name);
        const { group, distance: d } = nearest(vector, seeds, weights);
        if (group && d <= MAX_DISTANCE) {
            add(group, name, vector);
        }
        else {
            const created = newGroup(sites.length);
            add(created, name, vector);
            seeds.push(created);
        }
    }
    const minSize = Math.max(MIN_SITE_READS, MIN_GROUP_FRACTION * informative.length);
    const big = (group) => group.members.length >= minSize;
    const regroup = (leaders) => {
        const ret = leaders.map(() => newGroup(sites.length));
        for (const name of informative) {
            const vector = vectors.get(name);
            const { group } = nearest(vector, leaders, weights);
            if (group) {
                add(ret[leaders.indexOf(group)], name, vector);
            }
        }
        return ret.filter(group => group.members.length > 0);
    };
    const groups = regroup(regroup(seeds.filter(big)).filter(big));
    const sorted = groups.length > 1 ? groups.sort(compareGroups) : [];
    const telling = sites.findIndex((_, i) => sorted.some(group => alleleAt(group, i) !== alleleAt(sorted[0], i)));
    const site = sites[telling];
    return sorted.map(group => ({
        members: group.members,
        at: site?.at,
        allele: site?.describe(alleleAt(group, telling), group.members),
    }));
}
/** the state most of a group's reads have at a site */
function alleleAt(group, site) {
    const [ref, alt] = group.counts[site];
    return alt > ref ? 1 : 0;
}
const groupLabel = (index) => String.fromCharCode(65 + (index % 26));
/**
 * Each read's group within its sample by row name, `A` the first, and what the
 * group has at the heaviest site its sample's groups differ at. A sample whose
 * reads agree has no groups, and is named for what most of them have at the
 * heaviest site the samples together differ at. A read spanning none of its
 * sample's sites is in no group. Each allele also has the event it is named
 * for and a colour, the reference grey and the others in the order met.
 */
export function clusterAlleles(reads, arrays, window, referenceName) {
    const reference = reads.find(read => read.name === referenceName);
    const bySample = new Map();
    for (const read of reads) {
        if (read !== reference) {
            const sampleReads = bySample.get(read.sample) ?? [];
            sampleReads.push(read);
            bySample.set(read.sample, sampleReads);
        }
    }
    const clusters = new Map();
    const alleles = new Map();
    const alleleEvents = new Map();
    const [shared] = bySample.size > 1
        ? variantSites(reads.filter(read => read !== reference), reference, arrays, window)
        : [];
    for (const sampleReads of bySample.values()) {
        const groups = clusterSample(sampleReads, reference, arrays, window);
        groups.forEach((group, i) => {
            for (const name of group.members) {
                clusters.set(name, groupLabel(i));
                if (group.allele !== undefined) {
                    alleles.set(name, group.allele);
                }
            }
            if (group.allele !== undefined && group.at !== undefined) {
                alleleEvents.set(group.allele, group.at);
            }
        });
        if (groups.length === 0 && shared) {
            const members = sampleReads
                .map(read => read.name)
                .filter(name => shared.states.has(name));
            const alt = members.filter(name => shared.states.get(name) === 1).length;
            const allele = shared.describe(2 * alt > members.length ? 1 : 0, members);
            for (const name of members) {
                alleles.set(name, allele);
            }
            if (members.length > 0 && !alleleEvents.has(allele)) {
                alleleEvents.set(allele, shared.at);
            }
        }
    }
    const alternates = [...alleleEvents.keys()].filter(allele => allele !== REFERENCE_ALLELE);
    const alleleColors = new Map([
        ...(alleleEvents.has(REFERENCE_ALLELE)
            ? [[REFERENCE_ALLELE, REFERENCE_COLOR]]
            : []),
        ...alternates.map((allele, i) => [allele, ALLELE_COLORS[i % ALLELE_COLORS.length]]),
    ]);
    return { clusters, alleles, alleleEvents, alleleColors };
}
export function clusterReads(reads, arrays, window, referenceName) {
    return clusterAlleles(reads, arrays, window, referenceName).clusters;
}
//# sourceMappingURL=clusters.js.map