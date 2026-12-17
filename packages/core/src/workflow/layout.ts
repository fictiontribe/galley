/**
 * The layouts a stored file has had, so a file an earlier version saved is
 * read, not set aside. Each layout reads only its own `version`, and the
 * current version is the number of layouts. A later version adds its layout
 * at the end, and each older layout transforms what it read into the new
 * shape.
 */
import { z } from "zod";

/** Oldest first. */
export type Layouts<T> = readonly [z.ZodType<T>, ...z.ZodType<T>[]];

const Versioned = z.object({ version: z.number() });

export function readLayout<T>(raw: unknown, layouts: Layouts<T>): { kind: "read"; value: T } | { kind: "newer" } | { kind: "unreadable" } {
  const version = Versioned.safeParse(raw).data?.version;

  if (version === undefined || !Number.isInteger(version) || version < 1) return { kind: "unreadable" };
  if (version > layouts.length) return { kind: "newer" };
  const read = layouts[version - 1]?.safeParse(raw);

  return read?.success ? { kind: "read", value: read.data } : { kind: "unreadable" };
}
