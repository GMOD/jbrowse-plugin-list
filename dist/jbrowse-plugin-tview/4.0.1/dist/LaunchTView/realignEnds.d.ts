import type { ReadLayout } from './readLayout';
interface Interval {
    start: number;
    end: number;
}
interface Context {
    ref: {
        seq: string;
        start: number;
    };
    arrays: Interval[];
}
/**
 * The reads, each one whose end spells an indel two of `carriers` carry given
 * it, and the names of those given one. A read given one keeps no query, since
 * its row no longer spells the read as aligned.
 */
export declare function realignReadEnds(reads: ReadLayout[], ref: Context['ref'], arrays?: Interval[], carriers?: ReadLayout[]): {
    reads: ReadLayout[];
    realigned: Set<string>;
};
export {};
