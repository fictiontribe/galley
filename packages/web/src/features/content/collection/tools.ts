/** Search and sort earn their place past this many entries; a short list is read at a glance. */
export const TOOLS_FROM = 12;

/**
 * What a collection's toolbar holds: search and sort once the list is long,
 * the Edited / New filter only while something in it is edited or new. While
 * a search is typed or a filter chosen, both stay, so either can be put back.
 */
export function collectionTools({ total, changed, filtering }: { total: number; changed: boolean; filtering: boolean }): { search: boolean; filter: boolean } {
  return { search: total > TOOLS_FROM || filtering, filter: changed || filtering };
}
