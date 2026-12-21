import { DOCUMENT_TYPES, MAX_TEXT_CHARS, MAX_VIEWS, MB, VIEWABLE_BYTES } from "@galley/core/ai/attachment-limits";
import { currentIntl } from "@/lib/intl";

export class AttachmentLimitError extends Error {}

function tooLarge(): never {
  // i18n: A document attached in chat is too large to read.
  throw new AttachmentLimitError(currentIntl().formatMessage({ id: "xhg6ymjr", defaultMessage: "Split the document into smaller files. Attach up to 32 pages or slides and 80,000 characters at once." }));
}

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = Math.ceil(width);
  element.height = Math.ceil(height);
  const ctx = element.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  return ctx;
}

// SVG is only decoded in an image context. Never insert document markup into the editor.
async function raster(blob: Blob) {
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  try {
    await image.decode();
    const scale = Math.min(1600 / Math.max(image.naturalWidth, image.naturalHeight), blob.type === "image/svg+xml" ? Infinity : 1);
    const ctx = canvas(image.naturalWidth * scale, image.naturalHeight * scale);
    ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height);
    return ctx.canvas;
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export async function renderAttachment(file: File, mime: string) {
  const views: string[] = [];
  let extractedText = "";
  let encoded = 0;
  let plainChars = 0;
  const add = (page: HTMLCanvasElement) => {
    const url = page.toDataURL("image/jpeg", 0.84);
    encoded += url.length;
    if (views.length >= MAX_VIEWS || encoded > 32 * MB || url.length > VIEWABLE_BYTES * 4 / 3) tooLarge();
    views.push(url);
  };
  if (mime.startsWith("image/")) {
    if (file.size > VIEWABLE_BYTES || /svg|avif/.test(mime)) add(await raster(file));
  } else if (mime.startsWith("text/")) {
    if (file.size > 4 * MAX_TEXT_CHARS) tooLarge();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (!text.trim() || text.includes("\u0000")) throw new Error();
    plainChars = text.length;
    if (plainChars > MAX_TEXT_CHARS) tooLarge();
  } else if (mime === DOCUMENT_TYPES.pdf) {
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useWasm: false, maxImageSize: 32_000_000 });
    try {
      const doc = await task.promise;
      if (doc.numPages > MAX_VIEWS) tooLarge();
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1600 / Math.max(size.width, size.height) });
        const ctx = canvas(viewport.width, viewport.height);
        await page.render({ canvas: ctx.canvas, viewport }).promise;
        add(ctx.canvas);
        const text = await page.getTextContent();
        extractedText += text.items.map((item) => "str" in item ? item.str : "").join(" ") + "\n";
        if (extractedText.length > MAX_TEXT_CHARS) tooLarge();
        page.cleanup();
      }
    } finally {
      await task.destroy();
    }
  } else {
    const { unzipSync, strFromU8 } = await import("fflate");
    const data = new Uint8Array(await file.arrayBuffer());
    let expanded = 0;
    let entries = 0;
    const parts = unzipSync(data, { filter(entry) {
      expanded += entry.originalSize;
      if (++entries > 2500 || expanded > 64 * MB) tooLarge();
      return mime === DOCUMENT_TYPES.docx && /^word\/(document\.xml|_rels\/document\.xml\.rels|media\/[^/]+)$/.test(entry.name);
    } });
    if (mime === DOCUMENT_TYPES.pptx) {
      const { loadPresentation, getSlides } = await import("@office-kit/pptx");
      const { renderSlideToSvg } = await import("@office-kit/pptx-preview");
      const deck = await loadPresentation(data);
      const slides = getSlides(deck);
      if (slides.length > MAX_VIEWS) tooLarge();
      for (const slide of slides) {
        const svg = renderSlideToSvg(deck, slide, { textLayout: "svg" });
        add(await raster(new Blob([svg], { type: "image/svg+xml" })));
      }
    } else {
      const xml = new DOMParser().parseFromString(strFromU8(parts["word/document.xml"]!), "application/xml");
      if (xml.querySelector("parsererror")) throw new Error();
      // Paragraphs include table cells, which keep their row and column separators.
      for (const node of xml.getElementsByTagNameNS("*", "p")) {
        extractedText += Array.from(node.getElementsByTagNameNS("*", "t"), (t) => t.textContent).join("");
        extractedText += node.parentElement?.localName === "tc" && node.parentElement.nextElementSibling ? "\t" : "\n";
        if (extractedText.length > MAX_TEXT_CHARS) tooLarge();
      }
      // Skip orphaned media (for example, pictures deleted from an earlier revision).
      const rels = parts["word/_rels/document.xml.rels"];
      const used = new Set(Array.from(xml.getElementsByTagNameNS("*", "blip"), (node) =>
        node.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed")));
      const paths = new Set<string>();
      if (rels) {
        const relationships = new DOMParser().parseFromString(strFromU8(rels), "application/xml");
        for (const rel of relationships.getElementsByTagNameNS("*", "Relationship")) {
          if (!used.has(rel.getAttribute("Id")) || rel.getAttribute("TargetMode") === "External") continue;
          const target = rel.getAttribute("Target") ?? "";
          paths.add(target.startsWith("/") ? target.slice(1) : "word/" + target);
        }
      }
      for (const [path, bytes] of Object.entries(parts)) {
        if (!paths.has(path)) continue;
        if (/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path)) {
          add(await raster(new Blob([new Uint8Array(bytes)], { type: path.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream" })));
        }
      }
    }
  }
  if (!mime.startsWith("image/") && !plainChars && !views.length && !extractedText.trim()) throw new Error();
  return { views, extractedText, chars: plainChars || extractedText.length };
}
