import { expect } from "vitest";
import type { HostedResource } from "../../src/hosting/types";

/**
 * Whether main's screens left a row's name out: when its English detail held the name whole between spaces, and wasn't
 * only the name (web features/hosting/logic.ts `resourceWords` on main). The server now says so itself, as `namedInDetail`.
 */
function namedAsOnMain({ name, detail = "" }: HostedResource): boolean {
  const tokens = detail.split(/\s+/).map((token) => token.replace(/^[(“"]+/, "").replace(/[,.;:)”"]+$/, ""));

  return detail.trim() !== name && tokens.includes(name);
}

/** Every row says its name once, as main's screens did: the name left out exactly where main left it out. */
export function expectNamedAsOnMain(resources: HostedResource[]): void {
  const row = (resource: HostedResource, named: boolean) => `${resource.kind} ${resource.name}: ${named ? "named in its detail" : "name beside it"}`;

  expect(resources.map((resource) => row(resource, resource.namedInDetail === true))).toEqual(resources.map((resource) => row(resource, namedAsOnMain(resource))));
}
