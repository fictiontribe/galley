import { describe, expect, it } from "vitest";
import { roleMayCall } from "@galley/core/install/route-access";
import type { ApiRouteKey } from "@galley/core/api";
import { siteScreens } from "../../src/app/nav";

const as = (role: "owner" | "editor" | "contributor") => (route: ApiRouteKey) => roleMayCall(role, route);
const offersOnline = (role: "owner" | "editor" | "contributor", hosted: boolean) => siteScreens(as(role), hosted).some((screen) => screen.id === "online");

describe("the Online screen in the sidebar and the palette", () => {
  it("is an owner's always, an editor's once the site has a host, and never a contributor's", () => {
    expect([offersOnline("owner", false), offersOnline("owner", true)]).toEqual([true, true]);
    expect([offersOnline("editor", false), offersOnline("editor", true)]).toEqual([false, true]);
    expect([offersOnline("contributor", false), offersOnline("contributor", true)]).toEqual([false, false]);
  });
});
