// The kit's HTML reader keeps a template's content out of the page, as
// browsers do, however deeply templates nest.
import { describe, expect, it } from "vitest";
import { find, findAll, parseHtml, textOf } from "../src/visibility/html.js";
import { readPage } from "../src/visibility/page.js";

const VARIANTS = `<template data-galley-variants-of="k"><template data-galley-variant="a"><section><template><p>Own template text</p></template><p>After own template</p></section></template></template><p>Visible text</p>`;

const text = (html: string) => textOf(parseHtml(html));

describe("templates in the kit's HTML reader", () => {
  it("keeps nested template content out of the page text", () => {
    expect(text(VARIANTS)).toBe("Visible text");
  });

  it("keeps nested template content out of the markdown twin", () => {
    const html = `<!doctype html><html><head><title>Page</title></head><body><main><h1>Page</h1><section data-galley-section="k"><p>Default copy</p><pre><code>let a = 1;<template>hidden();</template></code></pre></section>${VARIANTS}</main></body></html>`;

    expect(readPage(html, { path: "/", url: "https://example.com/" }).markdown).toBe("# Page\n\nDefault copy\n\n```\nlet a = 1;\n```\n\nVisible text");
  });

  it("reads markup in an attribute value as part of the value", () => {
    expect(text(`<img alt="The <template> element" src="a.png"><p>Visible one</p> <template><img alt="</template>" src="b.png"><p>Hidden</p></template> <p>Visible two</p>`)).toBe("Visible one Visible two");
  });

  it("ignores template tags inside comments", () => {
    expect(text(`<!-- <template> --><p>Visible one</p> <template><!-- </template> --><p>Hidden</p></template> <p>Visible two</p>`)).toBe("Visible one Visible two");
  });

  it("keeps a script in a template whole, even when it holds </template>", () => {
    expect(text(`<template><script>const end = "</template>";</script><p>Hidden</p></template><p>Visible</p>`)).toBe("Visible");
  });

  it("reads <template-card> as an ordinary element", () => {
    expect(text(`<template-card><p>Card text</p></template-card> <template><template-card>In a template</template-card><p>Hidden</p></template> <p>Visible</p>`)).toBe("Card text Visible");
  });

  it("reads uppercase template tags", () => {
    expect(text(`<TEMPLATE><TEMPLATE><p>Inner</p></TEMPLATE><p>Hidden</p></TEMPLATE><p>Visible</p>`)).toBe("Visible");
  });

  it("treats everything after an unclosed template as its content", () => {
    expect(text(`<html><body><main><p>Visible</p><template><template></template><p>Hidden</p></main></body></html>`)).toBe("Visible");
  });

  it("never finds an element inside a template, though the template itself can match", () => {
    const doc = parseHtml(`<main><template id="versions"><template></template><p class="x">Inside</p></template><p class="x" id="outside">Outside</p></main>`);

    expect(findAll(doc, (el) => el.attrs.class === "x").map((el) => el.attrs.id)).toEqual(["outside"]);
    expect(find(doc, (el) => el.name === "p")?.attrs.id).toBe("outside");
    expect(find(doc, (el) => el.name === "template")?.attrs.id).toBe("versions");
  });

  it("never lets a tag inside a template close an element outside it", () => {
    const doc = parseHtml(
      `<section id="outer"><template><template></template></section></div></template><p id="after">After</p></section> <p id="para">Before <template><template></template><section>In</section></template> after</p>`,
    );
    const para = find(doc, (el) => el.attrs.id === "para");

    expect(find(doc, (el) => el.attrs.id === "after")?.parent?.attrs.id).toBe("outer");
    expect(para ? textOf(para) : "").toBe("Before after");
  });
});
