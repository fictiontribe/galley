import { existsSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MediaConfig } from "../../src/types";
import { createWorkspace, listMedia, sanitizeMediaName, saveMedia, type Workspace } from "../../src/workspace/index";
import { officeFile, zipOf } from "./office-files";
import { cleanupAll, makeRepo, pngHeader, tempDir, WRITABLE, writeTree } from "./helpers";

const open: Workspace[] = [];
const MEDIA: MediaConfig = {
  dir: "public/images",
  publicPath: "/images",
  roots: [
    { dir: "public/images", publicPath: "/images" },
    { dir: "src/assets", publicPath: "/_assets" },
  ],
};

async function workspaceFor(root: string): Promise<Workspace> {
  // Media roots must be writable in content mode; the site model guarantees it, the test states it.
  const ws = await createWorkspace(root, {
    writable: () => ({ ...WRITABLE, content: [...WRITABLE.content, "src/assets/**"] }),
    watch: false,
  });

  open.push(ws);
  return ws;
}

afterEach(async () => {
  while (open.length) await open.pop()?.dispose();
  cleanupAll();
});

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40"/></svg>`;

describe("media library", () => {
  it("lists images under every root with dimensions, type and status", async () => {
    const root = makeRepo({
      "public/images/team/ana.png": pngHeader(640, 480),
      "public/images/logo.svg": SVG,
      "public/images/brochure.pdf": "%PDF-1.4\n",
      "public/images/notes.txt": "not media",
      "public/images/.hidden.png": pngHeader(1, 1),
      "src/assets/hero image.png": pngHeader(1600, 900),
    });

    writeTree(root, { "public/images/new.png": pngHeader(10, 20) });
    const outside = tempDir("ws-outside-");

    writeTree(outside, { "leak.png": pngHeader(5, 5) });
    symlinkSync(outside, join(root, "public/images/linked"));
    const ws = await workspaceFor(root);
    const items = await listMedia(ws, MEDIA);

    expect(items.map((i) => i.path)).toEqual([
      "public/images/brochure.pdf",
      "public/images/logo.svg",
      "public/images/new.png",
      "public/images/team/ana.png",
      "src/assets/hero image.png",
    ]);
    const byPath = Object.fromEntries(items.map((i) => [i.path, i]));

    expect(byPath["public/images/team/ana.png"]).toMatchObject({ url: "/images/team/ana.png", name: "ana.png", type: "image/png", width: 640, height: 480, status: "clean" });
    expect(byPath["public/images/logo.svg"]).toMatchObject({ type: "image/svg+xml", width: 120, height: 40 });
    expect(byPath["public/images/brochure.pdf"]).toMatchObject({ type: "application/pdf" });
    expect(byPath["public/images/brochure.pdf"]?.width).toBeUndefined();
    expect(byPath["public/images/new.png"]).toMatchObject({ status: "added", width: 10, height: 20 });
    expect(byPath["src/assets/hero image.png"]).toMatchObject({ url: "/_assets/hero%20image.png", width: 1600 });
  });

  it("re-measures a file when it changes, and not otherwise", async () => {
    const root = makeRepo({ "public/images/a.png": pngHeader(10, 10) });
    const ws = await workspaceFor(root);

    expect((await listMedia(ws, MEDIA))[0]).toMatchObject({ width: 10 });
    writeFileSync(join(root, "public/images/a.png"), pngHeader(30, 10));
    utimesSync(join(root, "public/images/a.png"), new Date(), new Date(Date.now() + 5000));
    expect((await listMedia(ws, MEDIA))[0]).toMatchObject({ width: 30 });
  });

  it("saves uploads with sanitised, collision-safe names and never overwrites", async () => {
    const root = makeRepo({ "public/images/my-photo-1.png": pngHeader(1, 1) });
    const ws = await workspaceFor(root);
    const events: string[] = [];

    ws.onChange((paths, origin) => events.push(`${origin}:${paths.join(",")}`));
    const first = await saveMedia(ws, MEDIA, { filename: "My Photo (1).PNG", data: pngHeader(300, 200) });
    const second = await saveMedia(ws, MEDIA, { filename: "my photo 1.png", data: pngHeader(300, 200) }, { origin: "agent" });

    expect(first).toMatchObject({ path: "public/images/my-photo-1-2.png", url: "/images/my-photo-1-2.png", name: "my-photo-1-2.png", width: 300, height: 200, status: "added", type: "image/png" });
    expect(second.path).toBe("public/images/my-photo-1-3.png");
    expect(Buffer.from(readFileSync(join(root, "public/images/my-photo-1.png"))).equals(Buffer.from(pngHeader(1, 1)))).toBe(true);
    expect(events).toEqual(["user:public/images/my-photo-1-2.png", "agent:public/images/my-photo-1-3.png"]);

    const nested = await saveMedia(ws, MEDIA, { filename: "Café Menü.svg", directory: "src/assets/menus", data: Buffer.from(SVG) });

    expect(nested).toMatchObject({ path: "src/assets/menus/cafe-menu.svg", url: "/_assets/menus/cafe-menu.svg", width: 120 });

    const russian = await saveMedia(ws, MEDIA, { filename: "Красное пальто.png", data: pngHeader(300, 200) });
    const again = await saveMedia(ws, MEDIA, { filename: "красное пальто.PNG", data: pngHeader(300, 200) });

    expect(russian).toMatchObject({ path: "public/images/красное-пальто.png", url: `/images/${encodeURIComponent("красное-пальто")}.png`, name: "красное-пальто.png", width: 300 });
    expect(again.path).toBe("public/images/красное-пальто-2.png");
    expect((await listMedia(ws, MEDIA)).map((item) => item.path)).toContain("public/images/красное-пальто.png");
  });

  it("refuses non-media types, oversized or fake images, and folders outside the media roots", async () => {
    const root = makeRepo({ "public/images/.keep": "" });
    const ws = await workspaceFor(root);

    await expect(saveMedia(ws, MEDIA, { filename: "run.sh", data: Buffer.from("echo") })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "page.html", data: Buffer.from("<html>") })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "big.pdf", data: new Uint8Array(25 * 1024 * 1024 + 1) })).rejects.toMatchObject({
      code: "invalid",
      message: expect.stringContaining("25 MB"),
    });
    await expect(saveMedia(ws, MEDIA, { filename: "fake.png", data: Buffer.from("<script>") })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "fake.pdf", data: Buffer.from('{"secret":"metadata"}') })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "fake.mp4", data: Buffer.from("not-an-mp4-video-header") })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "short.mp4", data: Buffer.from("0000ftyp") })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "fake.svg", data: Buffer.from('{"iam":"creds"}') })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "html.svg", data: Buffer.from("<html><script>alert(1)</script></html>") })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "bin.svg", data: Buffer.from([0x3c, 0x73, 0x76, 0x67, 0x00, 0x3e]) })).rejects.toMatchObject({ code: "invalid" });
    await expect(saveMedia(ws, MEDIA, { filename: "badutf8.svg", data: Buffer.from([0xff, 0xfe, 0x3c, 0x73, 0x76, 0x67, 0x3e]) })).rejects.toMatchObject({ code: "invalid" });
    // Valid PDF, MP4, and XML-prolog SVG still pass.
    const validPdf = await saveMedia(ws, MEDIA, { filename: "ok.pdf", data: Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n") });
    const validMp4 = await saveMedia(ws, MEDIA, { filename: "ok.mp4", data: Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]) });
    const validSvg = await saveMedia(ws, MEDIA, { filename: "prolog.svg", data: Buffer.from(`<?xml version="1.0"?><!-- logo -->${SVG}`) });

    expect(validPdf.type).toBe("application/pdf");
    expect(validMp4.type).toBe("video/mp4");
    expect(validSvg.type).toBe("image/svg+xml");
    await expect(saveMedia(ws, MEDIA, { filename: "a.png", directory: "src/components", data: pngHeader(1, 1) })).rejects.toMatchObject({ code: "forbidden" });
    await expect(saveMedia(ws, MEDIA, { filename: "a.png", directory: "../outside", data: pngHeader(1, 1) })).rejects.toMatchObject({ code: "forbidden" });
    await expect(saveMedia(ws, MEDIA, { filename: "a.png", directory: "public/imagesX", data: pngHeader(1, 1) })).rejects.toMatchObject({ code: "forbidden" });
    expect(existsSync(join(root, "src/components"))).toBe(false);
  });

  it("takes Word, Excel and PowerPoint files, and lists them", async () => {
    const ws = await workspaceFor(makeRepo({ "public/images/.keep": "" }));

    for (const [kind, type] of [["docx", "wordprocessingml.document"], ["xlsx", "spreadsheetml.sheet"], ["pptx", "presentationml.presentation"]] as const) {
      const saved = await saveMedia(ws, MEDIA, { filename: `Price List.${kind.toUpperCase()}`, data: officeFile(kind) });

      expect(saved).toMatchObject({ path: `public/images/price-list.${kind}`, url: `/images/price-list.${kind}`, type: `application/vnd.openxmlformats-officedocument.${type}` });
      expect(saved.width).toBeUndefined();
    }
    expect((await listMedia(ws, MEDIA)).map((item) => item.name)).toEqual(["price-list.docx", "price-list.pptx", "price-list.xlsx"]);
    // Some writers name the main part's type for every .xml part, rather than for the part itself.
    const byExtension = officeFile("docx", { type: "application/xml", types: '<Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' });

    await expect(saveMedia(ws, MEDIA, { filename: "sdk.docx", data: byExtension })).resolves.toMatchObject({ name: "sdk.docx" });
  });

  it("reads what an Office file holds, whatever its name says", async () => {
    const ws = await workspaceFor(makeRepo({ "public/images/.keep": "" }));
    const refused = (filename: string, data: Uint8Array) => expect(saveMedia(ws, MEDIA, { filename, data }), filename).rejects;
    const sheet = officeFile("xlsx");
    const invalid = { code: "invalid", message: expect.stringContaining("doesn't look like a valid") };

    await refused("a.docx", sheet).toMatchObject({ ...invalid, message: expect.stringContaining("valid Word document") });
    await refused("a.xlsx", officeFile("docx")).toMatchObject({ ...invalid, message: expect.stringContaining("valid Excel workbook") });
    await refused("a.pptx", sheet).toMatchObject({ ...invalid, message: expect.stringContaining("valid PowerPoint presentation") });
    await refused("page.docx", Buffer.from("<html><script>alert(1)</script></html>")).toMatchObject(invalid);
    await refused("plain.docx", zipOf({ "word/document.xml": "<main/>" })).toMatchObject(invalid);
    await refused("half.xlsx", sheet.subarray(0, sheet.length - 30)).toMatchObject(invalid);
    await refused("behind.xlsx", Buffer.concat([Buffer.from("alert(1)//"), sheet])).toMatchObject(invalid);
    // An older file, or one with a password, is this container rather than a ZIP.
    await refused("old.docx", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array<number>(600).fill(0)])).toMatchObject(invalid);
    await refused("template.docx", officeFile("docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml" })).toMatchObject(invalid);
    await refused("no-part.docx", officeFile("docx", { files: { "[Content_Types].xml": '<Types><Override PartName="/word/other.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' } })).toMatchObject(invalid);
    // A small file that unpacks to a huge one is not unpacked.
    await refused("bomb.docx", officeFile("docx", { types: " ".repeat(8 * 1024 * 1024) })).toMatchObject(invalid);
  });

  it("refuses macros and the older formats", async () => {
    const ws = await workspaceFor(makeRepo({ "public/images/.keep": "" }));
    const macros = { code: "invalid", message: expect.stringContaining("holds macros") };

    for (const extension of ["docm", "xlsm", "pptm", "doc", "xls", "ppt", "dotx", "xlsb", "zip"]) {
      await expect(saveMedia(ws, MEDIA, { filename: `a.${extension}`, data: officeFile("docx") }), extension).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining(".docx, .xlsx or .pptx") });
    }
    await expect(saveMedia(ws, MEDIA, { filename: "renamed.docx", data: officeFile("docx", { type: "application/vnd.ms-word.document.macroEnabled.main+xml" }) })).rejects.toMatchObject(macros);
    await expect(saveMedia(ws, MEDIA, { filename: "project.xlsx", data: officeFile("xlsx", { files: { "xl/vbaProject.bin": "x" } }) })).rejects.toMatchObject(macros);
    await expect(saveMedia(ws, MEDIA, { filename: "named.pptx", data: officeFile("pptx", { types: '<Override PartName="/ppt/a.bin" ContentType="application/vnd.ms-office.vbaProject"/>' }) })).rejects.toMatchObject(macros);
    await expect(saveMedia(ws, MEDIA, { filename: "sheet.xlsx", data: officeFile("xlsx", { files: { "xl/macrosheets/sheet1.xml": "x" } }) })).rejects.toMatchObject(macros);
    await expect(saveMedia(ws, MEDIA, { filename: "hidden.docx", data: officeFile("docx", { types: '<Override PartName="/word/a.bin" ContentType="application/vnd.ms-office.&#118;baProject"/>' }) })).rejects.toMatchObject({ code: "invalid" });
  });

  it("sanitises names to lowercase kebab with the original extension", () => {
    expect(sanitizeMediaName("Hello World!.JPEG")).toEqual({ base: "hello-world", ext: "jpeg" });
    expect(sanitizeMediaName("../../etc/passwd.png")).toEqual({ base: "passwd", ext: "png" });
    expect(sanitizeMediaName("....png")).toEqual({ base: "image", ext: "png" });
    expect(sanitizeMediaName("Ünïcode Ñame.webp")).toEqual({ base: "unicode-name", ext: "webp" });
  });

  it("keeps the letters of every script, and is never a path, only dots or control characters", () => {
    expect(sanitizeMediaName("Привет, мир.MP4")).toEqual({ base: "привет-мир", ext: "mp4" });
    expect(sanitizeMediaName("Йога й ёлка.png")).toEqual({ base: "йога-й-ёлка", ext: "png" });
    expect(sanitizeMediaName("春の庭（ガーデン）.jpg")).toEqual({ base: "春の庭-ガーデン", ext: "jpg" });
    expect(sanitizeMediaName("हिन्दी चित्र.png")).toEqual({ base: "हिन्दी-चित्र", ext: "png" });
    expect(sanitizeMediaName("..\\..\\фото.png")).toEqual({ base: "фото", ext: "png" });
    expect(sanitizeMediaName("a/../..\u0000.png")).toEqual({ base: "image", ext: "png" });
    expect(sanitizeMediaName("\u202Egnp.exe\u0007.png")).toEqual({ base: "gnp-exe", ext: "png" });
    expect(sanitizeMediaName("\u0301\u0301.png")).toEqual({ base: "image", ext: "png" });
    expect(sanitizeMediaName("\u3164.png")).toEqual({ base: "image", ext: "png" });
    expect(sanitizeMediaName("ж\uFE0F.png")).toEqual({ base: "ж", ext: "png" });
    expect(sanitizeMediaName("a\u034Fb\u180Bc\u17B4d.png")).toEqual({ base: "a-b-c-d", ext: "png" });
    expect(sanitizeMediaName("می\u200Cخواهم.png")).toEqual({ base: "می-خواهم", ext: "png" });
    const long = sanitizeMediaName(`${"𠀀".repeat(70)}.png`).base;
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(200);
    expect(long).toBe("𠀀".repeat(50));
  });
});
