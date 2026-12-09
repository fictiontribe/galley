import { describe, expect, it } from "vitest";
import { CRAWLERS, finding } from "@galley/core/seo";
import { agentLede, agentViewWords, audienceChoice, AUDIENCE_OF, batchesFor, checkedWords, crawlerChangeWords, kindLabel, pageName, rebaseChoices, sampleWords, sourceOwner, tallyWords, WRITE_LABEL } from "@/features/seo/logic";

describe("Search & AI copy", () => {
  it("says where what an agent reads came from, and when no page lives at the address", () => {
    const read = { url: "/about/", text: "About the bakery", truncated: false };

    expect(agentViewWords({ ...read, kind: "markdown", from: "/about.md, from the last build (2 hours old)" })).toBe("The page’s own markdown version: /about.md, from the last build (2 hours old).");
    expect(agentViewWords({ ...read, kind: "text", from: "the running preview (your unpublished changes included)" })).toBe("No markdown version, so this is the page’s text as sent, before any script runs, read from the running preview (your unpublished changes included).");
    expect(agentViewWords({ ...read, kind: "content", from: "the content files (start the preview or build the site to see what is actually sent)" })).toBe("Read from the content files (start the preview or build the site to see what is actually sent).");
    expect(agentViewWords({ url: "/nowhere/", kind: "missing" })).toBe("No page lives at this address, so an agent gets nothing here.");
  });

  it("says the findings' tally in one line, leaving out what there is none of", () => {
    expect(tallyWords({ must: 1, should: 1, idea: 2 })).toBe("1 must fix, 1 should fix, and 2 ideas.");
    expect(tallyWords({ must: 0, should: 3, idea: 1 })).toBe("3 should fix and 1 idea.");
    expect(tallyWords({ must: 0, should: 0, idea: 0 })).toBe("Nothing to fix.");
  });

  it("says how many rendered pages were checked in good grammar", () => {
    expect(sampleWords({ sampled: 1, total: 14 })).toBe("1 of 14 pages was checked as sent.");
    expect(sampleWords({ sampled: 3, total: 14 })).toBe("3 of 14 pages were checked as sent.");
    expect(sampleWords({ sampled: 14, total: 14 })).toBe("");
  });

  it("names who documents a finding, and marks judgements as such", () => {
    const documented = finding("title-duplicate", { path: "a.md", url: "/a/", pageTitle: "About" });
    const judged = finding("thin-page", { path: "a.md", url: "/a/" });
    const measured = finding("link-broken", { path: "a.md", url: "/a/" });

    expect(sourceOwner(documented)).toBe("Google");
    expect(kindLabel(documented)).toBe("Documented by Google");
    expect(kindLabel(judged)).toBe("A judgment, not proven");
    expect(kindLabel(measured)).toBe("Measured");
    expect(kindLabel(finding("image-alt-filename", { path: "a.md" }))).toBe("Documented by W3C");
    expect(pageName(documented)).toBe("About");
    expect(pageName(finding("sitemap-missing", {}))).toBeNull();
  });

  it("names who documents a finding from the source's publisher, never from the words of its label", () => {
    const documented = finding("title-duplicate", { path: "a.md", url: "/a/" });
    const translated = { ...documented, source: { ...documented.source!, label: "Google 検索セントラル: タイトルリンク" } };

    expect(sourceOwner(translated)).toBe("Google");
    expect(kindLabel(translated)).toBe("Documented by Google");
  });

  it("leads what an AI agent reads with what was served, keeping a kit's sentence only when it publishes nothing", () => {
    const kit = { file: "src/data/visibility.json", llmsTxt: false, llmsFullTxt: false, markdownTwins: false, agentPage: false };
    const nothing = { kit, summary: "The site kit is set to publish no agent-readable version (src/data/visibility.json). The preview serves no llms.txt.", served: "The preview serves no llms.txt." };

    expect(agentLede(nothing)).toBe(nothing.summary);
    expect(agentLede({ ...nothing, kit: { ...kit, llmsTxt: true }, summary: "The site kit publishes llms.txt, set in src/data/visibility.json. The preview serves llms.txt." })).toBe("The preview serves no llms.txt.");
    expect(agentLede({ summary: "The preview serves llms.txt.", served: "The preview serves llms.txt." })).toBe("The preview serves llms.txt.");
  });

  it("says what a site check read, from its numbers", () => {
    expect(checkedWords(12, { source: "none", sampled: 0, total: 9 })).toBe("Checked 12 entries in the content.");
    expect(checkedWords(1, { source: "preview", sampled: 1, total: 1 })).toBe("Checked 1 entry in the content and 1 rendered page.");
    expect(checkedWords(30, { source: "build", sampled: 20, total: 24 })).toBe("Checked 30 entries in the content and 20 rendered pages (a sample of 24).");
    expect(checkedWords(1234, { source: "build", sampled: 60, total: 1234 })).toBe("Checked 1,234 entries in the content and 60 rendered pages (a sample of 1,234).");
  });

  it("names a finding's page as the rest of the app does: Home page, a data file's own name, never a path", () => {
    const stockists = { label: "Stockists", kind: "data" as const, path: "src/data/stockists.json" };

    expect(pageName(finding("link-broken", { path: "src/content/pages/index.md", url: "/", pageTitle: "Caddow — coats and knitwear, made in runs of forty" }))).toBe("Home page");
    expect(pageName(finding("link-broken", { path: "src/data/stockists.json" }), [stockists])).toBe("Stockists");
    expect(pageName(finding("link-broken", { path: "src/data/stockists.json" }))).toBe("Stockists");
    expect(pageName(finding("title-long", { path: "src/content/pages/atelier.md", url: "/atelier/", pageTitle: "The atelier — where the coats are cut" }))).toBe("The atelier");
  });

  it("offers a batch only when more than one page can be written, with the count in the button", () => {
    const one = finding("description-missing", { path: "a.md", field: ["description"], write: "description" });
    const two = finding("description-missing", { path: "b.md", field: ["description"], write: "description" });
    const fixable = { ...finding("noindex-important", { path: "c.md" }), fix: { label: "Let search engines show it", edits: [] } };

    expect(batchesFor([one]).writes).toEqual([]);
    expect(batchesFor([one, two, fixable])).toEqual({ writes: [{ kind: "description", count: 2 }], fixes: [fixable] });
    expect(WRITE_LABEL.description.many(14)).toBe("Write the 14 missing descriptions");
    expect(WRITE_LABEL.alt.many(1)).toBe("Write alt text for 1 image");
  });
});

describe("crawler choices waiting to be confirmed", () => {
  it("says how many rules will change and to what, for the bar beside the switches", () => {
    expect(crawlerChangeWords([])).toBeNull();
    expect(crawlerChangeWords([{ label: "Anthropic's training crawler", to: "block" }])).toEqual({
      title: "1 rule will change",
      detail: "Block Anthropic's training crawler. Nothing changes until you confirm.",
      confirm: "Change 1 rule",
    });
    const many = crawlerChangeWords([
      { label: "OpenAI's training crawler", to: "block" },
      { label: "Anthropic's training crawler", to: "block" },
      { label: "Common Crawl's crawler", to: "allow" },
    ]);
    expect(many?.title).toBe("3 rules will change");
    expect(many?.detail).toBe("Block OpenAI's training crawler and Anthropic's training crawler; allow Common Crawl's crawler. Nothing changes until you confirm.");
    expect(many?.confirm).toBe("Change 3 rules");
    const four = crawlerChangeWords(["OpenAI's training crawler", "Anthropic's training crawler", "Google's Gemini training control", "Apple's AI training control"].map((label) => ({ label, to: "block" as const })));
    expect(four?.detail).toBe("Block OpenAI's training crawler, Anthropic's training crawler, Google's Gemini training control, and 1 more. Nothing changes until you confirm.");
  });

  it("keeps a choice not yet confirmed when the audit is read again", () => {
    const saved = { GPTBot: "allow", ClaudeBot: "allow", CCBot: "allow" } as const;
    const draft = { ...saved, ClaudeBot: "block" as const };
    // The audit reran after a fix elsewhere; nothing about crawlers changed.
    expect(rebaseChoices(draft, saved, { ...saved })).toEqual(draft);
    // The saved rules changed underneath (another tab blocked CCBot): that comes through, the pending choice stays.
    expect(rebaseChoices(draft, saved, { ...saved, CCBot: "block" })).toEqual({ GPTBot: "allow", ClaudeBot: "block", CCBot: "block" });
    // Saved as chosen: it simply stops being a change.
    expect(rebaseChoices(draft, saved, { ...saved, ClaudeBot: "block" })).toEqual({ ...saved, ClaudeBot: "block" });
  });
});

describe("the two crawler choices", () => {
  const every = (choice: "allow" | "block") => Object.fromEntries(CRAWLERS.map((crawler) => [crawler.token, choice]));

  it("put every crawler in the code's list under one of the two, the way the kit's own policy words count them", () => {
    const by = (audience: "assistants" | "training") => CRAWLERS.filter((crawler) => AUDIENCE_OF[crawler.purpose] === audience).map((crawler) => crawler.token);
    expect(by("assistants")).toEqual(["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"]);
    expect(by("training")).toEqual(["GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot"]);
  });

  it("are on or off only when every crawler under them agrees, and otherwise say which differ", () => {
    expect(audienceChoice(CRAWLERS, every("allow"), "training")).toEqual({ state: "allow", note: null });
    expect(audienceChoice(CRAWLERS, every("block"), "assistants")).toEqual({ state: "block", note: null });
    // A crawler with no choice yet follows the site-wide rules, which allow it.
    expect(audienceChoice(CRAWLERS, {}, "assistants")).toEqual({ state: "allow", note: null });
    expect(audienceChoice(CRAWLERS, { ...every("allow"), GPTBot: "block" }, "training")).toEqual({ state: "mixed", note: "OpenAI's training crawler is blocked." });
    expect(audienceChoice(CRAWLERS, { ...every("allow"), GPTBot: "block" }, "assistants")).toEqual({ state: "allow", note: null });
    expect(audienceChoice(CRAWLERS, { ...every("block"), "OAI-SearchBot": "allow" }, "assistants")).toEqual({ state: "mixed", note: "Only ChatGPT's search crawler is allowed." });
  });
});
