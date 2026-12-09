// Where the catalog scripts read and write. Everything they make goes to out/
// beside them, or to $OUT.

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(here, "../../..");
// Resolved, because build-images.mjs makes file:// addresses from it.
export const OUT = process.env.OUT ? resolve(process.env.OUT) : join(here, "out");
export const CAPTURES = join(OUT, "captures");
