import { describe, expect, it } from "vitest";
import { prepareAttachments } from "../../src/ai/attachments";
import { MB, DOCUMENT_TYPES } from "../../src/ai/attachment-limits";

function file(mime: string, data: Buffer) {
  return { name: "example", mime, dataUrl: `data:${mime};base64,${data.toString("base64")}` };
}

describe("assistant file limits", () => {
  it("checks decoded bytes, including the exact configured boundary", () => {
    const one = file("image/png", Buffer.alloc(MB));
    expect(prepareAttachments([one], 1)[0]?.data.length).toBe(MB);
    expect(() => prepareAttachments([file("image/png", Buffer.alloc(MB + 1))], 1)).toThrow(/1 MB/);
    expect(() => prepareAttachments(Array(7).fill(one))).toThrow(/six/);
    expect(() => prepareAttachments(Array(3).fill(file("image/png", Buffer.alloc(9 * MB))))).toThrow(/25 MB/);
  });

  it("requires page previews for a PDF, keeps it out of media and rejects unknown types", () => {
    const pdf = file(DOCUMENT_TYPES.pdf, Buffer.from("%PDF-1.7"));
    expect(() => prepareAttachments([pdf])).toThrow();
    expect(() => prepareAttachments([file("application/octet-stream", Buffer.from("binary"))])).toThrow();
    const jpeg = file("image/jpeg", Buffer.from([255, 216, 255, 217]));
    const [page] = prepareAttachments([{ ...pdf, views: [jpeg.dataUrl], extractedText: "heading" }]);
    expect(page?.ext).toBeUndefined();
    expect(page?.visual[0]?.mime).toBe("image/jpeg");
    expect(page?.text).toBe("heading");
  });
});
