/**
 * The Office files the media library takes, as downloads: Word, Excel and
 * PowerPoint in their current formats. Files with macros (.docm, .xlsm,
 * .pptm) and the older binary formats (.doc, .xls, .ppt) are not among them.
 * Shared by the engine, the server and the app; what a file holds is checked
 * in workspace/office.ts.
 */

export const OFFICE_TYPES: Readonly<Record<string, string>> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** Whether a file's name or path is that of an Office file the library takes. */
export function isOfficeFile(name: string): boolean {
  return /\.(?:docx|xlsx|pptx)$/i.test(name);
}
