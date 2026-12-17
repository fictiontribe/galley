// A rendered page's templates are inert: parsePage records nothing inside
// one, however deeply templates nest.
import { describe, expect, it } from "vitest";
import { parsePage } from "../../src/seo/html";

const VARIANTS = `<template data-galley-variants-of="k"><template data-galley-variant="a"><section><template><p>Own template text</p></template><p>After own template</p></section></template></template><p>Visible text</p>`;

const page = (body: string) => parsePage(`<!doctype html><html><head><title>Page</title></head><body>${body}</body></html>`);

describe("templates in a rendered page", () => {
  it("keeps nested template content out of the page text", () => {
    expect(page(VARIANTS).text).toBe("Visible text");
  });

  it("reads markup in an attribute value as part of the value", () => {
    const facts = page(`<img alt="The <template> element" src="a.png"><p>Visible one</p><template><img alt="</template>" src="b.png"><p>Hidden</p></template><p>Visible two</p>`);

    expect(facts.text).toBe("Visible one Visible two");
    expect(facts.images.map((image) => image.alt)).toEqual(["The <template> element"]);
  });

  it("ignores template tags inside comments", () => {
    expect(page(`<!-- <template> --><p>Visible one</p><template><!-- </template> --><p>Hidden</p></template><p>Visible two</p>`).text).toBe("Visible one Visible two");
  });

  it("keeps a script in a template whole, even when it holds </template>", () => {
    expect(page(`<template><script>const end = "</template>";</script><p>Hidden</p></template><p>Visible</p>`).text).toBe("Visible");
  });

  it("reads <template-card> as an ordinary element", () => {
    expect(page(`<template-card><p>Card text</p></template-card><template><template-card>In a template</template-card><p>Hidden</p></template><p>Visible</p>`).text).toBe("Card text Visible");
  });

  it("reads uppercase template tags", () => {
    expect(page(`<TEMPLATE><TEMPLATE><p>Inner</p></TEMPLATE><p>Hidden</p></TEMPLATE><p>Visible</p>`).text).toBe("Visible");
  });

  it("treats everything after an unclosed template as its content", () => {
    expect(page(`<p>Visible</p><template><template></template><p>Hidden</p>`).text).toBe("Visible");
  });

  it("records nothing inside a template but the template's own id", () => {
    const facts = page(
      `<template id="versions"><template id="inner"><p>Inner</p></template><h2 id="heading">Hidden heading</h2><a id="link" href="/hidden/">Hidden link</a><img src="hidden.png" alt="Hidden"><link rel="alternate" href="/hidden.md"><meta name="description" content="Hidden"><script type="application/ld+json">{"@type":"Thing"}</script><noscript>Hidden</noscript></template><h2 id="shown">Shown heading</h2><a href="/shown/">Shown link</a>`,
    );

    expect([...facts.ids]).toEqual(["versions", "shown"]);
    expect(facts.headings).toEqual([{ level: 2, text: "Shown heading" }]);
    expect(facts.anchors.map((anchor) => anchor.href)).toEqual(["/shown/"]);
    expect(facts.images).toEqual([]);
    expect(facts.links).toEqual([]);
    expect(facts.metas.size).toBe(0);
    expect(facts.jsonld).toEqual([]);
    expect(facts.text).toBe("Shown heading Shown link");
  });
});
