/**
 * The files in a paste, or none when it is really text. Copying a file in
 * Finder also puts its name on the clipboard, and copying cells from a
 * spreadsheet also puts a picture of them there: only formatted text next to
 * plain text means the text is what was meant.
 */
export function pastedFiles(data: DataTransfer | null): File[] {
  if (!data?.files.length) return [];
  if (data.getData('text/html') && data.getData('text/plain')) return [];
  return Array.from(data.files);
}
