// 404 is a missing file, and so is 403 from a bucket that does not let a
// reader list it; anything else leaves the file's presence unknown, such as a
// network error, or a server that answers a missing file without CORS
export function isMissingFile(error: unknown) {
  return (
    error instanceof Error &&
    (/\bHTTP 40[34]\b/.test(error.message) ||
      (error as { code?: unknown }).code === 'ENOENT')
  )
}
