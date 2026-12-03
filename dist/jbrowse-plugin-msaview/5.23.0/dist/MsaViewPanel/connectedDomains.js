/**
 * The query row's domains on the genome, as data plus color objects. A
 * cross-plugin contract: jbrowse-plugin-protein3d reads it off the view.
 *
 * In grammar-of-graphics terms, `features` is the data: each feature's
 * accession, name, `kind` and regions, and in `fields` the value of every
 * field an alignment mark reads. `color` is one color channel: a categorical scale
 * over `accession`, whose `scale.domain` lists the accessions, `scale.range`
 * the fills the alignment draws them in, and `scale.names` what a guide (a
 * legend) names them. The genome track's display and the structure's overview
 * rows read it. `connectedMarks` is the alignment's marks, each its filter
 * and the color object it paints through, pinned to the colors the alignment
 * dealt, which a consumer coloring by one of those fields reads.
 */
import { isSiteType } from 'react-msaview';
import { seqPosToGenomeRegions } from './msaCoordToGenomeCoord';
export function annotationKind(featureType) {
    return isSiteType(featureType) ? 'site' : 'domain';
}
// a feature's value for a field, as react-msaview's marks read it: an
// Annotation property, else a GFF attribute or a features record's field
function featureField(annotation, field) {
    const own = Reflect.get(annotation, field);
    const value = own ?? annotation.attributes?.[field];
    return typeof value === 'string' ? value : undefined;
}
function fieldColorOf(model, mark) {
    const color = mark.encoding?.color ?? model.encoding?.color;
    return color && 'field' in color ? color : undefined;
}
/** every field a mark's filter tests or its color reads */
function markFields(model) {
    return [
        ...new Set(model.alignmentMarks.flatMap(mark => {
            const color = fieldColorOf(model, mark);
            return [
                ...(mark.filter ?? []).map(p => p.field),
                ...(color ? [color.field] : []),
            ];
        })),
    ];
}
function fieldValues(annotation, fields) {
    return Object.fromEntries(fields.flatMap(field => {
        const value = featureField(annotation, field);
        return value === undefined ? [] : [[field, value]];
    }));
}
function mergeAdjacent(regions) {
    const merged = [];
    for (const region of regions.toSorted((a, b) => a.start - b.start)) {
        const last = merged.at(-1);
        if (last?.refName === region.refName && region.start <= last.end) {
            last.end = Math.max(last.end, region.end);
        }
        else {
            merged.push({ ...region });
        }
    }
    return merged;
}
/**
 * The genome regions under the query row's residues `positions`, 0-based
 * ungapped.
 */
export function residuesToGenomeRegions(model, positions) {
    const pieces = [];
    for (const pos of positions) {
        pieces.push(...seqPosToGenomeRegions(model, pos));
    }
    return mergeAdjacent(pieces);
}
/**
 * Each feature of the query row some alignment mark draws, in file order, with
 * the fill of the first mark drawing it. While `marks` is unset one mark draws
 * every feature in the overlay's colors. Hidden columns do not narrow it, so
 * a domain keeps all its residues on the genome and the structure.
 */
function drawnFills(model) {
    const marks = model.showDomains
        ? model.markFeatures.map((features, i) => ({
            drawn: new Set(features),
            colors: model.markStyles[i]?.colors,
        }))
        : [];
    const fills = new Map();
    for (const annotation of model.annotationsByRow[model.querySeqName] ?? []) {
        const fill = marks
            .find(m => m.drawn.has(annotation))
            ?.colors?.get(annotation)?.fill;
        if (fill) {
            fills.set(annotation, fill);
        }
    }
    return fills;
}
/**
 * The query row's domains as the alignment draws them, one per accession, so
 * a CDD site's scattered residues are one feature, in the fill of the first
 * one drawn. Empty while the domain overlay is off.
 */
export function connectedDomains(model) {
    const fills = drawnFills(model);
    const fields = markFields(model);
    const byAccession = new Map();
    for (const annotation of fills.keys()) {
        const list = byAccession.get(annotation.accession);
        if (list) {
            list.push(annotation);
        }
        else {
            byAccession.set(annotation.accession, [annotation]);
        }
    }
    const placed = [...byAccession]
        .flatMap(([accession, annotations]) => {
        // annotations count residues 1-based inclusive
        const positions = new Set();
        for (const { start, end } of annotations) {
            for (let pos = start - 1; pos < end; pos++) {
                positions.add(pos);
            }
        }
        const first = annotations[0];
        const fill = fills.get(first);
        const regions = residuesToGenomeRegions(model, positions);
        const values = fieldValues(first, fields);
        return fill && regions.length > 0
            ? [
                {
                    feature: {
                        name: model.annotationTypes.get(accession)?.name ?? first.name,
                        accession,
                        kind: annotationKind(first.featureType),
                        regions,
                        ...(Object.keys(values).length > 0 ? { fields: values } : {}),
                    },
                    fill,
                    residues: positions.size,
                },
            ]
            : [];
    })
        .toSorted((a, b) => b.residues - a.residues);
    return {
        features: placed.map(p => p.feature),
        color: {
            field: 'accession',
            scale: {
                domain: placed.map(p => p.feature.accession),
                range: placed.map(p => p.fill),
                names: placed.map(p => p.feature.name),
            },
        },
    };
}
// the accessions of the query row's features a mark draws, each in its fill
function accessionColor(model, i) {
    const drawn = new Set(model.markFeatures[i]);
    const colors = model.markStyles[i]?.colors;
    const fills = new Map();
    for (const annotation of model.annotationsByRow[model.querySeqName] ?? []) {
        const fill = colors?.get(annotation)?.fill;
        if (drawn.has(annotation) && fill && !fills.has(annotation.accession)) {
            fills.set(annotation.accession, {
                fill,
                name: model.annotationTypes.get(annotation.accession)?.name ??
                    annotation.name,
            });
        }
    }
    return {
        field: 'accession',
        scale: {
            domain: [...fills.keys()],
            range: [...fills.values()].map(f => f.fill),
            names: [...fills.values()].map(f => f.name),
        },
        legend: { title: 'Domains' },
    };
}
function pinnedColor(channel, scale) {
    const items = scale.items.flatMap(({ value, label, color }) => value !== undefined && color !== undefined ? [{ value, label, color }] : []);
    return {
        field: channel.field,
        scale: scale.kind === 'ordinal'
            ? {
                domain: items.map(item => item.value),
                range: items.map(item => item.color),
                names: items.map(item => item.label),
            }
            : (channel.scale ?? {}),
        legend: { title: scale.title },
    };
}
/**
 * The alignment's marks while the overlay is on, each with the color object
 * it paints through: its own `encoding.color`, else the view's top-level one,
 * else the accession palette over the query row's features it draws
 */
export function connectedMarks(model) {
    return model.showDomains
        ? model.alignmentMarks.map((mark, i) => {
            const written = mark.encoding?.color ?? model.encoding?.color;
            const field = fieldColorOf(model, mark);
            return {
                ...(mark.filter ? { filter: mark.filter } : {}),
                encoding: {
                    color: field
                        ? pinnedColor(field, model.scaleOf(field, 'features'))
                        : written?.value !== undefined
                            ? { value: written.value }
                            : accessionColor(model, i),
                },
            };
        })
        : [];
}
