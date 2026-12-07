/** How a page sits on the proofing table: drawn at its own width, shrunk to the room it has. No JSX, so it is unit-tested. */

export interface SheetFit {
  /** The page's own width and height, in its pixels. */
  width: number;
  height: number;
  /** How much it is shrunk to fit the table (1: not at all). */
  scale: number;
}

/**
 * A page drawn `width` pixels wide (wider when `grow` and the table has the
 * room) and shrunk to fit a table `room` wide, so a narrow pane still shows
 * the desktop layout rather than the phone one. It fills the table's height.
 */
export function fitSheet(width: number, room: { width: number; height: number }, grow = false): SheetFit {
  if (room.width <= 0 || room.height <= 0) return { width, height: Math.max(0, room.height), scale: 1 };
  const drawn = grow ? Math.max(width, room.width) : width;
  const scale = Math.min(1, room.width / drawn);
  return { width: drawn, height: room.height / scale, scale };
}

/** How much a sheet's frame is shrunk on screen: the overlay's coordinates times this are screen pixels. */
export function sheetScale(frame: { offsetWidth: number; getBoundingClientRect(): { width: number } }): number {
  return frame.offsetWidth > 0 ? frame.getBoundingClientRect().width / frame.offsetWidth : 1;
}
