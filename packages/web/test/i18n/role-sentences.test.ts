import { describe, expect, it } from "vitest";
import { ACCOUNT_ROLES, roleMay } from "@galley/core/install/accounts";
import { BUILD_MODE_LEVEL, ROUTE_ACCESS, SITE_SETTINGS_LEVEL, roleMayCall } from "@galley/core/install/route-access";

// Forms, Scripts and Redirects say who may do what in whole sentences ("An editor or owner can turn it
// on.", "An owner of this editor chooses where the site is hosted."), so each language can say it its
// own way. Those sentences name the roles; if the levels change, they have to change with them.
describe("the roles the app's sentences name", () => {
  it("an editor or owner has build mode", () => {
    expect(ACCOUNT_ROLES.filter((role) => roleMay(role, BUILD_MODE_LEVEL))).toEqual(["owner", "editor"]);
  });
  it("an owner changes the site's settings", () => {
    expect(ACCOUNT_ROLES.filter((role) => roleMay(role, SITE_SETTINGS_LEVEL))).toEqual(["owner"]);
  });
  it("an editor or owner publishes", () => {
    // The route useMay asks before it picks "you publish" or "an editor or owner publishes".
    const publish = "POST /api/sites/:siteId/publish" as const;
    expect(ROUTE_ACCESS[publish]).toBe("publish");
    expect(ACCOUNT_ROLES.filter((role) => roleMayCall(role, publish))).toEqual(["owner", "editor"]);
  });
});
