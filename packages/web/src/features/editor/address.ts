/** "/about" or "about/" → "/about"; absent or unsafe → "/". Only paths on the site itself. */
export function normalizeUrl(value: string | null): string {
  if (!value) return "/";
  const trimmed = value.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    try {
      const url = new URL(trimmed);
      return url.pathname + url.search;
    } catch {
      return "/";
    }
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/** "/" is where nobody asked for a page: on a site served under a path, that is the address of its first page ("/docs/"), since "/" isn't there. */
export function addressOnSite(asked: string, homeUrl: string | undefined): string {
  return asked === "/" ? (homeUrl ?? "/") : asked;
}
