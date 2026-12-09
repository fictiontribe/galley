// The catalog images for each theme, as HTML pages 1600×900: the cover and four
// gallery images. Every screen on them is a file from out/captures
// (capture-demos.mjs, capture-editor.mjs, capture-looks.mjs); the devices,
// frames and the Galley band around those screens are plain CSS.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DEMOS } from "./capture-demos.mjs";
import { CAPTURES, REPO } from "./paths.mjs";

const file = (path) => pathToFileURL(path).href;
const shot = (theme, name) => file(join(CAPTURES, theme, `${name}.png`));
const svg = (name) => readFileSync(join(REPO, "brand/logo", name), "utf8").replace(/ width="[^"]*" height="[^"]*"/, "");
const font = (path) => {
  if (!existsSync(join(REPO, path))) {
    console.error(`${path} is missing. Run corepack pnpm install at the repo root first.`);
    process.exit(1);
  }
  return file(join(REPO, path));
};

export const THEMES = {
  lowfield: {
    name: "Lowfield",
    category: ["Studio & small business", "Astro template"],
    specs: ["Astro 7", "17 sections", "3 looks"],
    display: { family: "Newsreader", weight: 360, tracking: "-0.03em" },
    paper: "oklch(97.2% 0.009 82)",
    ink: "oklch(21.5% 0.016 58)",
    muted: "oklch(42% 0.02 60)",
    accent: "oklch(48% 0.138 38)",
    editor: {
      head: "Your client edits the words. Your code stays as you wrote it.",
      lead: "Every Lowfield section opens as a form. Your client can retype words on the page too, and each change waits in Proof until someone presses Publish.",
    },
  },
  ferrow: {
    name: "Ferrow",
    category: ["B2B software & SaaS", "Astro template"],
    specs: ["Astro 7", "29 sections", "3 looks"],
    display: { family: "Bricolage Grotesque", weight: 640, tracking: "-0.035em" },
    paper: "oklch(98% 0.006 165)",
    ink: "oklch(22% 0.025 185)",
    muted: "oklch(43% 0.022 185)",
    accent: "oklch(46% 0.1 172)",
    editor: {
      head: "Marketing edits the words. Your code stays as you wrote it.",
      lead: "Every Ferrow section opens as a form. Marketing can retype words on the page too, and each change waits in Proof until someone presses Publish.",
    },
  },
  caddow: {
    name: "Caddow",
    category: ["Fashion & editorial", "Astro template"],
    specs: ["Astro 7", "20 sections", "3 looks"],
    display: { family: "Bodoni Moda", weight: 430, tracking: "-0.025em" },
    paper: "oklch(97.3% 0.004 95)",
    ink: "oklch(17% 0.006 70)",
    muted: "oklch(42% 0.008 70)",
    accent: "oklch(43% 0.2 266)",
    editor: {
      head: "Your client edits the words. Your code stays as you wrote it.",
      lead: "Every Caddow section opens as a form, and a click on a picture opens the media library. Each change waits in Proof until someone presses Publish.",
    },
  },
  sarking: {
    name: "Sarking",
    category: ["Long-form blog", "Astro template"],
    specs: ["Astro 7", "18 sections", "3 looks"],
    display: { family: "Fraunces", weight: 520, tracking: "-0.02em" },
    paper: "oklch(96.8% 0.016 90)",
    ink: "oklch(22.5% 0.03 265)",
    muted: "oklch(44.5% 0.03 265)",
    accent: "oklch(44% 0.14 262)",
    editor: {
      head: "Writers edit the words. Your code stays as you wrote it.",
      lead: "Every Sarking page and post opens as a form, and writers can retype words on the page too. Each change waits in Proof until someone presses Publish.",
    },
  },
};

// A function, so the fonts are looked for only when an image is built: write-listings.mjs needs IMAGES, not the starters installed.
const fonts = () => `
@font-face { font-family: "Figtree"; src: url(${font("brand/fonts/figtree-latin-wght-normal.woff2")}) format("woff2"); font-weight: 300 900; }
@font-face { font-family: "Plex Mono"; src: url(${font("brand/fonts/ibm-plex-mono-latin-500-normal.woff2")}) format("woff2"); font-weight: 500; }
@font-face { font-family: "Newsreader"; src: url(${font("brand/fonts/newsreader-latin-opsz-normal.woff2")}) format("woff2"); font-weight: 200 800; }
@font-face { font-family: "Bricolage Grotesque"; src: url(${font("starters/astro-saas/node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2")}) format("woff2"); font-weight: 200 800; }
@font-face { font-family: "Bodoni Moda"; src: url(${font("starters/astro-editorial/node_modules/@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-opsz-normal.woff2")}) format("woff2"); font-weight: 400 900; }
@font-face { font-family: "Fraunces"; src: url(${font("starters/astro-blog/node_modules/@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2")}) format("woff2"); font-weight: 100 900; }
`;

const css = (t) => `
${fonts()}
* { box-sizing: border-box; margin: 0; }
html, body { width: 1600px; height: 900px; overflow: hidden; }
body { position: relative; font-family: "Figtree", sans-serif; -webkit-font-smoothing: antialiased; background: ${t.paper}; color: ${t.ink}; }
.display { font-family: "${t.display.family}", serif; font-weight: ${t.display.weight}; letter-spacing: ${t.display.tracking}; }
.mono { font: 500 20px/1 "Plex Mono", monospace; letter-spacing: .08em; text-transform: uppercase; }
img.screen { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top center; }

.laptop { position: absolute; }
.laptop .lid { background: #0d0d0f; border-radius: 22px 22px 0 0; padding: 16px 16px 20px; }
.laptop .lid .glass { aspect-ratio: 16 / 10; overflow: hidden; border-radius: 4px; }
.laptop .base { position: relative; height: 20px; margin: 0 -7%; background: linear-gradient(#d9d9de, #a7a7ae 70%, #7d7d84); border-radius: 0 0 14px 14px; }
.laptop .base::before { content: ""; position: absolute; left: 50%; top: 0; width: 15%; height: 8px; transform: translateX(-50%); background: #8d8d94; border-radius: 0 0 8px 8px; }
.tablet { position: absolute; background: #0d0d0f; border-radius: 30px; padding: 14px; }
.tablet .glass { aspect-ratio: 834 / 1112; overflow: hidden; border-radius: 16px; }
.phone { position: absolute; background: #0d0d0f; border-radius: 44px; padding: 10px; }
.phone .glass { aspect-ratio: 390 / 844; overflow: hidden; border-radius: 35px; }
.laptop .lid, .tablet, .phone { box-shadow: inset 0 0 0 1.5px #2b2b30, 0 40px 80px -30px rgb(40 30 20 / .45); }

.band { position: absolute; left: 0; right: 0; bottom: 0; height: 112px; background: #2E2BFF; color: #fff; display: flex; align-items: center; padding: 0 92px; }
.band .made { display: inline-flex; align-items: center; gap: 16px; font-size: 34px; font-weight: 500; }
.band .made svg { height: 56px; width: auto; display: block; }
.band .mono { margin-left: auto; font-size: 21px; color: rgb(255 255 255 / .82); }
.label { color: ${t.muted}; font-size: 17px; margin-bottom: 16px; }
.frame { position: absolute; padding: 12px; border-radius: 20px; background: linear-gradient(#E9E0D2, #D9CCB7 60%); box-shadow: inset 0 0 0 1px rgb(26 23 18 / .06), 0 60px 140px -60px rgb(26 23 18 / .32); }
.frame .crop { overflow: hidden; border-radius: 9px; box-shadow: 0 0 0 1px rgb(26 23 18 / .1); }
.frame .crop img { display: block; }
`;

const page = (t, body, caption) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${css(t)}</style></head><body>${body}<div class="band"><div class="made">Made for ${svg("lockup-reverse.svg").replace(/#A4A1FF|#F2ECE1/g, "#fff")}</div><div class="mono">${caption}</div></div></body></html>`;

const laptop = (src, style) => `<div class="laptop" style="${style}"><div class="lid"><div class="glass"><img class="screen" src="${src}"></div></div><div class="base"></div></div>`;
const tablet = (src, style) => `<div class="tablet" style="${style}"><div class="glass"><img class="screen" src="${src}"></div></div>`;
const phone = (src, style) => `<div class="phone" style="${style}"><div class="glass"><img class="screen" src="${src}"></div></div>`;

const cover = (theme) => {
  const t = THEMES[theme];
  return page(
    t,
    `<div style="position:absolute;left:92px;top:96px;width:600px">
      <div class="display" style="font-size:172px;line-height:.9">${t.name}</div>
      <div style="margin-top:30px;font-size:44px;line-height:1.17;font-weight:450;color:${t.muted};letter-spacing:-.012em">${t.category.join("<br>")}</div>
      <div class="mono" style="margin-top:28px;color:${t.accent}">${t.specs.join(" · ")}</div>
    </div>
    ${laptop(shot(theme, "desktop"), "left:800px;top:76px;width:940px")}
    ${phone(shot(theme, "phone"), "left:600px;top:340px;width:204px")}`,
    "Visual editing · Proof · Open source"
  );
};

const editor = (theme) => {
  const t = THEMES[theme];
  const width = 964;
  return page(
    t,
    `<div style="position:absolute;left:88px;top:76px;width:420px">
      <h1 class="display" style="font-size:50px;line-height:1.06;text-wrap:balance">${t.editor.head}</h1>
      <p style="margin-top:26px;font-size:22px;line-height:1.45;color:${t.muted}">${t.editor.lead}</p>
    </div>
    <div class="frame" style="left:548px;top:56px"><div class="crop" style="width:${width}px;height:${Math.round((860 * width) / 1440)}px"><img src="${shot(theme, "editor-form")}" style="width:${width}px"></div></div>
    <div style="position:absolute;left:88px;top:560px;width:820px">
      <div class="mono label">In Proof</div>
      <img src="${shot(theme, "editor-proof-card")}" style="display:block;width:100%;border-radius:8px;box-shadow:0 1px 2px rgb(26 23 18 / .08),0 30px 60px -24px rgb(26 23 18 / .4)">
    </div>`,
    "The theme in Galley’s editor"
  );
};

const pages = (theme) => {
  const t = THEMES[theme];
  const w = 680;
  const gap = 120;
  const left = (1600 - (2 * w + gap)) / 2;
  const top = 128;
  return page(
    t,
    DEMOS[theme].pages
      .map((p, i) => `<div style="position:absolute;left:${left + i * (w + gap)}px;top:${top}px"><div class="mono label">${p.label}</div></div>${laptop(shot(theme, `page-${i + 1}`), `left:${left + i * (w + gap)}px;top:${top + 40}px;width:${w}px`)}`)
      .join(""),
    "On a desktop"
  );
};

const phones = (theme) => {
  const t = THEMES[theme];
  const w = 290;
  const gap = 96;
  const left = (1600 - (3 * w + 2 * gap)) / 2;
  return page(
    t,
    DEMOS[theme].phones
      .map((p, i) => `<div style="position:absolute;left:${left + i * (w + gap)}px;top:66px"><div class="mono label">${p.label}</div></div>${phone(shot(theme, `phone-${i + 1}`), `left:${left + i * (w + gap)}px;top:104px;width:${w}px`)}`)
      .join(""),
    "On a phone"
  );
};

const looks = (theme) => {
  const t = THEMES[theme];
  const { looks } = JSON.parse(readFileSync(join(CAPTURES, theme, "looks.json"), "utf8"));
  const w = 432;
  const gap = 84;
  const left = (1600 - (looks.length * w + (looks.length - 1) * gap)) / 2;
  const dark = existsSync(join(CAPTURES, theme, `look-${looks[0].id}-dark.png`));
  return page(
    t,
    looks
      .map((look, i) => {
        const x = left + i * (w + gap) - (dark ? 30 : 0);
        return `<div style="position:absolute;left:${x}px;top:64px;display:flex;align-items:center;gap:14px"><span class="mono label" style="margin:0">${look.label}</span>${look.swatches
          .map((c) => `<i style="width:16px;height:16px;border-radius:50%;background:${c};box-shadow:inset 0 0 0 1px rgb(0 0 0 / .15)"></i>`)
          .join("")}</div>
          ${tablet(shot(theme, `look-${look.id}`), `left:${x}px;top:104px;width:${w}px`)}
          ${dark ? phone(shot(theme, `look-${look.id}-dark`), `left:${x + w - 100}px;top:${104 + 270}px;width:170px`) : ""}`;
      })
      .join(""),
    dark ? "3 looks, each light and dark" : "3 looks"
  );
};

/** The upload set, in the order the listing shows it: the cover, then four gallery images. */
export const IMAGES = [
  { id: "01-cover", html: cover, about: (theme) => `${THEMES[theme].name}'s home page on a laptop and a phone, with its name and the Galley band (the cover)` },
  { id: "02-made-for-galley", html: editor, about: () => "the site open in Galley's editor with one change made, and that change as Proof shows it" },
  { id: "03-pages", html: pages, about: (theme) => `${DEMOS[theme].pages.map((p) => p.label.toLowerCase()).join(" and ")}, on a desktop` },
  { id: "04-phones", html: phones, about: (theme) => `${DEMOS[theme].phones.map((p) => p.label.toLowerCase()).join(", ")}, on a phone` },
  { id: "05-looks", html: looks, about: (theme) => `the home page in each of its three looks${theme === "sarking" ? ", light and dark" : ""}` },
];
