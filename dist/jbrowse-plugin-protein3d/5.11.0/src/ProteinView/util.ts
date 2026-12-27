interface HoveredState {
  hoverPosition: {
    coord: number
    refName: string
    assemblyName?: string
  }
}

/**
 * How one assembly spells what a hover names. The hover and the transcript
 * spell a chromosome independently, and the hover can come from a genome view
 * on another assembly, so every comparison goes through the assembly.
 */
export interface GenomeNaming {
  canonicalRefName: (refName: string) => string
  isAssembly: (assemblyName: string | undefined) => boolean
}

/** The first assembly of the session's view with this id, if it shows one. */
export function viewAssemblyName(
  session: { views: { id: string }[] },
  viewId: string,
) {
  const view = session.views.find(v => v.id === viewId)
  const names = view && 'assemblyNames' in view ? view.assemblyNames : undefined
  const first: unknown = Array.isArray(names) ? names[0] : undefined
  return typeof first === 'string' ? first : undefined
}

interface NamingAssembly {
  name: string
  initialized?: boolean
  getCanonicalRefName: (refName: string) => string | undefined
}

export interface NamingAssemblyManager {
  get: (name: string) => NamingAssembly | undefined
}

/**
 * `initialized` gates getCanonicalRefName, which throws on every host until
 * the aliases load; until then the raw name is the whole answer. An unknown
 * assembly accepts no named hover, since nothing says which genome it meant.
 */
export function assemblyNaming(
  assemblyManager: NamingAssemblyManager,
  assemblyName: string | undefined,
): GenomeNaming {
  const assembly = assemblyName ? assemblyManager.get(assemblyName) : undefined
  return {
    canonicalRefName: r =>
      (assembly?.initialized ? assembly.getCanonicalRefName(r) : undefined) ??
      r,
    isAssembly: name =>
      name === undefined ||
      (!!assembly && assemblyManager.get(name)?.name === assembly.name),
  }
}

export function checkHovered(hovered: unknown): hovered is HoveredState {
  return (
    !!hovered &&
    typeof hovered === 'object' &&
    'hoverPosition' in hovered &&
    !!hovered.hoverPosition &&
    typeof hovered.hoverPosition === 'object' &&
    'coord' in hovered.hoverPosition &&
    'refName' in hovered.hoverPosition
  )
}

/**
 * A genome hover, resolved to a 0-based transcript (protein) position.
 *
 * `session.hovered` is global — it is set by whichever LinearGenomeView the
 * cursor was last over, on any assembly — and its `coord` is 1-based display
 * (see pxToBp), hence `coord - 1`. `g2p` is keyed by 0-based genome position on
 * the transcript's *own* refName, so the refName gate is load-bearing: without
 * it the same numeric coordinate on an unrelated chromosome matches a key and
 * reports a residue for a different locus.
 *
 * The two sides name the chromosome independently, so the gate has to compare
 * canonical names. The view reports the assembly's own (`1` on jbrowse.org's
 * hg38), while the mapping carries the feature's, straight out of the file
 * (`chr1` in GENCODE) — equal strings only by luck of which pair of files a
 * config happens to use. Compared raw, every hover on such a config silently
 * missed, which is how it shipped: nothing throws, the residue just never
 * lights up. The same coordinate on another assembly's same-named chromosome
 * is a different locus, so the hover's assembly is gated too.
 */
export function genomeHoverToTranscriptPos(
  hovered: unknown,
  mapping: { g2p: Record<number, number>; refName: string } | undefined,
  naming: GenomeNaming,
): number | undefined {
  if (!mapping || !checkHovered(hovered)) {
    return undefined
  }
  const { coord, refName, assemblyName } = hovered.hoverPosition
  const { canonicalRefName, isAssembly } = naming
  return isAssembly(assemblyName) &&
    canonicalRefName(refName) === canonicalRefName(mapping.refName)
    ? mapping.g2p[coord - 1]
    : undefined
}

/**
 * The 0-based transcript residues genome regions name, in order: each whose
 * codon has a base in one. A ribosome that slips back reads a base in two
 * codons, and g2p_mapper's `g2p` keeps the later. A region holding all of one
 * of them names that one alone, since a codon published by another view spans
 * the other's base too.
 */
export function residuesInRegions(
  { p2gCodon }: { p2gCodon: Record<number, readonly number[]> },
  regions: readonly { start: number; end: number }[],
) {
  const touched = Object.entries(p2gCodon).flatMap(([pos, codon]) => {
    const bases = codon.filter(b =>
      regions.some(r => b >= r.start && b < r.end),
    )
    return bases.length > 0
      ? [{ pos: Number(pos), bases, whole: bases.length === codon.length }]
      : []
  })
  const held = new Set(touched.filter(t => t.whole).flatMap(t => t.bases))
  return touched
    .filter(t => t.whole || t.bases.some(b => !held.has(b)))
    .map(t => t.pos)
}

/** What a thrown value says, for a status line. A plain object stringifies to
 * "[object Object]", which tells the reader nothing, so it is spelled out. */
export function errorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return typeof error === 'string' ? error : JSON.stringify(error)
}
