/**
 * What an AI tool's caller is told when a tool fails: no key this editor
 * holds for the site's repository, and no key of a shape it can tell.
 */
import { describe, expect, it } from "vitest";
import { english } from "@galley/core/messages";
import { GalleyError } from "@galley/core";
import { rememberRepositoryKey } from "@galley/core/workspace";
import { failure } from "../src/server";

describe("a tool's failure", () => {
  it("cuts kept keys and key shapes out of the message", () => {
    const shaped = `ghs_1234567_${"eyJhbGciOiJSUzI1NiJ9"}.${"cGF5bG9hZA".repeat(6)}.c2ln-_x`;

    rememberRepositoryKey("kept-key-for-the-repo-0099");
    for (const error of [new GalleyError("git", english(`The push said ${shaped} and kept-key-for-the-repo-0099`)), new Error(`boom ${shaped} kept-key-for-the-repo-0099`)]) {
      const said = JSON.stringify(failure(error));

      expect(said).not.toContain(shaped.slice(0, 24));
      expect(said).not.toContain("kept-key-for-the-repo-0099");
      expect(said).toContain("[redacted]");
    }
  });
});
