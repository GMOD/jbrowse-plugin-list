import {
  positionRuns,
  residueInsertionCode,
  residueNumber,
  residuePosition,
} from 'p2s_mapper'

import type { SelectionTarget } from './residueRanges'
import type { Entity } from 'p2s_mapper'

interface ResidueEnd {
  letter?: string
  number: number
  /** the A of 82A, an insertion code */
  insertion?: string
}

export interface ResidueQuery {
  chain?: string
  start: ResidueEnd
  end: ResidueEnd
}

const QUERY =
  /^(?:([^:\s]+):\s*)?([A-Za-z])?(-?\d+)([A-Za-z])?(?:\s*-\s*([A-Za-z])?(-?\d+)([A-Za-z])?)?$/

function residueEnd(
  letter: string | undefined,
  number: string,
  insertion: string | undefined,
): ResidueEnd {
  return {
    letter: letter?.toUpperCase(),
    number: Number(number),
    ...(insertion ? { insertion: insertion.toUpperCase() } : {}),
  }
}

/**
 * A residue or a range typed the way a paper names one, in the structure's
 * author numbering: `248`, `R248`, `A:248`, `245-250`, `A: R245-T250`, or with
 * an insertion code, `82A` or `H:Y100A-102`.
 */
export function parseResidueQuery(text: string): ResidueQuery | undefined {
  const match = QUERY.exec(text.trim())
  const [
    ,
    chain,
    startLetter,
    startNumber,
    startIns,
    endLetter,
    endNumber,
    endIns,
  ] = match ?? []
  const start = startNumber
    ? residueEnd(startLetter, startNumber, startIns)
    : undefined
  return start
    ? {
        chain,
        start,
        end: endNumber ? residueEnd(endLetter, endNumber, endIns) : start,
      }
    : undefined
}

function residueName({ letter, number, insertion }: ResidueEnd) {
  return `${letter ?? ''}${number}${insertion ?? ''}`
}

/** Residue order, as the file numbers them: 82 < 82A < 82B < 83. */
function compareResidues(
  a: { number: number; insertion?: string },
  b: { number: number; insertion?: string },
) {
  return (
    a.number - b.number || (a.insertion ?? '').localeCompare(b.insertion ?? '')
  )
}

/** The 0-based [start, end) runs of the entity's positions a query names:
 * every residue from its start to its end in author order, so 82-83 takes
 * 82A and 82B and a fusion partner numbered apart is left out. */
export function queryPositions(query: ResidueQuery, entity: Entity) {
  const positions: number[] = []
  for (let pos = 0; pos < entity.seq.length; pos++) {
    const residue = {
      number: residueNumber(entity, pos),
      insertion: residueInsertionCode(entity, pos),
    }
    if (
      compareResidues(residue, query.start) >= 0 &&
      compareResidues(residue, query.end) <= 0
    ) {
      positions.push(pos)
    }
  }
  return positionRuns(positions)
}

/** What to select for a checked query: author numbers, as a saved session
 * keeps them, unless it names an insertion code, which only positions say. */
export function residueQueryTarget(
  query: ResidueQuery,
  entity: Entity,
): SelectionTarget {
  return query.start.insertion || query.end.insertion
    ? { positions: queryPositions(query, entity) }
    : { residues: { start: query.start.number, end: query.end.number } }
}

function letterProblem(entity: Entity, end: ResidueEnd) {
  const position = residuePosition(entity, end.number, end.insertion)
  const actual = position === undefined ? undefined : entity.seq[position]
  const name = residueName({ ...end, letter: undefined })
  return end.letter && actual && actual !== end.letter
    ? `Residue ${name} is ${actual}${name}, not ${end.letter}${name}`
    : undefined
}

function queryProblem(query: ResidueQuery, entity: Entity | undefined) {
  const named =
    query.start === query.end
      ? residueName(query.start)
      : `${residueName(query.start)}-${residueName(query.end)}`
  return !entity
    ? 'The structure has not loaded'
    : compareResidues(query.end, query.start) < 0
      ? `${named} ends before it starts`
      : query.chain && !entity.chains.includes(query.chain)
        ? `Chain ${query.chain} is not a chain of the mapped entity (${entity.chains.join(', ')})`
        : queryPositions(query, entity).length === 0
          ? `No residue numbered ${named} in this structure`
          : (letterProblem(entity, query.start) ??
            letterProblem(entity, query.end))
}

/**
 * A typed residue read once: the query when it names residues the mapped
 * entity holds, else what is wrong with it. A chain prefix only has to name a
 * chain of the entity; the residues are lit on every copy of it.
 */
export function checkResidueQuery(text: string, entity: Entity | undefined) {
  const query = parseResidueQuery(text)
  const problem = query ? queryProblem(query, entity) : undefined
  return query
    ? problem === undefined
      ? { query }
      : { problem }
    : { problem: 'Type a residue number such as 248, R248, A:248 or 245-250' }
}
