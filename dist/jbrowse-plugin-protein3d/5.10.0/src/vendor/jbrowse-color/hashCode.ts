// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/util/hashCode.ts
// sha256 920eed30fc079d1de5a9850cc278711f61d4b86a0271a866c43fc991526b8a0e of what follows; edit the host and re-sync.

export function hashCode(str: string) {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i)
    hash |= 0
  }
  return hash
}
