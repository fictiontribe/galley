/**
 * planImport: what would be created where, and what can't be mapped. Pure —
 * no files, no network — so the same plan backs a dry run, the app's
 * preview screen and the real import.
 *
 * It never guesses a destination. Posts go to the collection that is
 * post-like (entries with a date and a body); when two qualify, or none
 * does, the plan asks. Fields are matched by meaning (fields.ts) and only
 * fields the collection actually has are set. Content the target can't hold
 * safely — a draft into a collection that can't mark drafts, a page behind a
 * password — is skipped with the reason, not imported "close enough".
 */
import { createHash } from "node:crypto";
import { say, type Said } from "@galley/core";
import { quoted, speak } from "@galley/core/messages";
import type { BlockType, Collection, Field, JsonValue, SiteModel } from "@galley/core/types";
import { htmlToText } from "./convert/dom";
import { convertItem } from "./convert/index";
import { summarize } from "./convert/html";
import { mapRoles, roleWords, setPath, uncoveredRequired, type Role, type RoleMap } from "./fields";
import { usesDatedFolders } from "./media";
import { buildRebuildBrief } from "./rebuild";
import { oldPath, pathKey, samePath } from "./redirects";
import { itemNote, listOf } from "./speech";
import type {
  CollectionTarget,
  FeatureNote,
  FieldMapping,
  ImportPlan,
  ItemNote,
  LeftBehind,
  MediaRef,
  PlanOptions,
  PlanQuestion,
  PlannedItem,
  RebuildBrief,
  Redirect,
  SkippedItem,
  WordPressItem,
  WordPressSite,
} from "./types";

// ─────────────────────────────────────────────────────────── choosing collections

function hasDate(collection: Collection): boolean {
  return Boolean(collection.dateField) || collection.fields.some((field) => field.type === "date" || field.type === "datetime");
}

function blocksField(collection: Collection): Field | undefined {
  return collection.fields.find((field) => field.type === "blocks");
}

/** A section type that holds plain prose: a "rich text" block with one markdown/text field. */
export function proseBlock(field: Field | undefined): { block: BlockType; textField: string } | null {
  if (!field?.blocks) return null;
  const named = (block: BlockType) => /rich.?text|prose|^text$|^content$|markdown|^body$|^copy$|article/i.test(block.type);
  const textField = (block: BlockType) =>
    block.fields.find((f) => f.type === "markdown" && /^(text|body|content|markdown|copy)$/i.test(f.key)) ??
    block.fields.find((f) => (f.type === "text" || f.type === "string" || f.type === "markdown") && /^(text|body|content|markdown|copy)$/i.test(f.key));

  for (const block of field.blocks.filter(named)) {
    const text = textField(block);
    const otherRequired = block.fields.filter((f) => f.required && f !== text && f.default === undefined && f.key !== field.discriminator);

    if (text && otherRequired.length === 0) return { block, textField: text.key };
  }
  return null;
}

function postCandidates(model: SiteModel): Collection[] {
  return model.collections.filter((collection) => collection.kind === "entries" && collection.create && collection.body && hasDate(collection));
}

function pageCandidates(model: SiteModel, exclude: string | undefined): Collection[] {
  return model.collections.filter(
    (collection) =>
      collection.kind === "entries" &&
      collection.create &&
      collection.url !== null &&
      collection.id !== exclude &&
      !hasDate(collection) &&
      (collection.body || proseBlock(blocksField(collection)) !== null)
  );
}

function optionsFor(collections: Collection[]): PlanQuestion["options"] {
  return collections.map((collection) => ({ value: collection.id, label: `${collection.label} (${collection.path})` }));
}

/** The answer a person would most likely give: the collection named like the thing, else the first. */
function likelyCollection(collections: Collection[], pattern: RegExp): string | undefined {
  return (collections.find((collection) => pattern.test(collection.id) || pattern.test(collection.label)) ?? collections[0])?.id;
}

const POSTS_NAMES = /^(blog|posts?|news|journal|articles?|stories|insights|updates)$/i;
const PAGES_NAMES = /^(pages?|site|main)$/i;

function question(id: PlanQuestion["id"], text: Said, options: PlanQuestion["options"], fallback: string | undefined): PlanQuestion {
  return { id, question: speak(text), options, ...(fallback && options.some((option) => option.value === fallback) ? { default: fallback } : {}) };
}

/** A field filled from the WordPress text: a note on the item, and the heading over every item it applies to. */
/* i18n: The WordPress import's plan, beside a description field of this site: where it gets its value when the SEO description
   has a field of its own. A phrase starting with “from”; the excerpt is WordPress's short summary. */
const EXCERPT_FIRST = say({ id: "qxorqhs7", defaultMessage: "from the excerpt, else the opening paragraph" });
// i18n: The WordPress import: the name shown for a WordPress item that has no title.
const UNTITLED = say({ id: "b700qhkm", defaultMessage: "(untitled)" });
// i18n: In a question of the WordPress import's plan, the name of the author field when the site's field has none.
const AUTHOR = say({ id: "v18y8rw0", defaultMessage: "Author" });

function writtenFrom(field: string, more: boolean): Said {
  /* i18n: A note on one imported item in the WordPress import's report, and the heading over every item it applies to.
     {field} is the name of a field of this site (such as Description); {source} says which part of the WordPress text
     it was written from. */
  return say({ id: "ez1lwgfx", defaultMessage: "{source, select, more {{field} was written from the text before the “more” break} other {{field} was written from the opening paragraph}}" }, { field, source: more ? "more" : "opening" });
}

function creditedTo(name: string, people: string): Said {
  /* i18n: A note on one imported item, in the WordPress import's report. {name} is a person's name on WordPress; {people}
     is the name of the collection of people on this site (such as Authors). */
  return say({ id: "ce00q4cy", defaultMessage: "On WordPress it was written by “{name}”, who isn't in {people}; it's credited to the person chosen for the import." }, { name, people });
}

/* i18n: Headings in the WordPress import's plan and report over what a WordPress site used that a static site can't do by
   itself (site-wide features). {feature} picks which. */
const featureTitle = (feature: FeatureNote["feature"]) =>
  say({ id: "u3omnbkr", defaultMessage: "{feature, select, forms {Forms} comments {Comments} ecommerce {Shop features} membership {Members-only content} search {Site search} events {Events calendar} multilingual {Translations} other {Scripts in content}}" }, { feature: feature === "e-commerce" ? "ecommerce" : feature });
const FEATURE_TITLES: Record<FeatureNote["feature"], Said> = {
  forms: featureTitle("forms"),
  comments: featureTitle("comments"),
  "e-commerce": featureTitle("e-commerce"),
  membership: featureTitle("membership"),
  search: featureTitle("search"),
  events: featureTitle("events"),
  multilingual: featureTitle("multilingual"),
  scripts: featureTitle("scripts"),
};

// ─────────────────────────────────────────────────────────── targets

function describeContent(collection: Collection): CollectionTarget["content"] {
  if (collection.body) return { kind: "body" };
  const field = blocksField(collection);
  const prose = proseBlock(field);

  if (field && prose) return { kind: "section", field: field.key, blockType: prose.block.type, textField: prose.textField, discriminator: field.discriminator ?? "type" };
  return { kind: "none" };
}

/** The row for where the WordPress content goes: the body, or one section. */
function contentField(content: CollectionTarget["content"]): FieldMapping[] {
  if (content.kind === "body") {
    return [
      {
        field: "(body)",
        // i18n: The WordPress import's plan: the name of an entry's main text, in the list of this site's fields.
        label: speak(say({ id: "u48z2bh4", defaultMessage: "Body" })),
        // i18n: The WordPress import's plan, beside the entry's main text: it comes from the WordPress content. A phrase starting with “from”.
        from: speak(say({ id: "r1zkqqtb", defaultMessage: "from the content, converted to Markdown" })),
      },
    ];
  }
  if (content.kind !== "section") return [];
  return [
    {
      field: content.field,
      // i18n: The WordPress import's plan: the name of an entry's sections, in the list of this site's fields. Sections are the blocks a page is built from.
      label: speak(say({ id: "zji0bi6d", defaultMessage: "Sections" })),
      // i18n: The WordPress import's plan, beside the entry's sections: the WordPress content becomes one section. A phrase starting with “from”. {blockType} is the section type's id, such as “rich-text”.
      from: speak(say({ id: "nmw0lijw", defaultMessage: "from the content, as one “{blockType}” section" }, { blockType: content.blockType })),
    },
  ];
}

function targetFor(collection: Collection, wp: WordPressSite): { target: CollectionTarget; roles: RoleMap } {
  const roles = mapRoles(collection);
  const fields: FieldMapping[] = Object.entries(roles).map(([role, ref]) => ({
    field: ref!.path.join("."),
    label: ref!.field.label,
    from: speak(role === "description" && roles.seoDescription ? EXCERPT_FIRST : roleWords(role as Role)),
  }));
  const content = describeContent(collection);
  const unmapped: string[] = [];
  const items = wp.items;

  const nowhere = (detail: "seoTitles" | "taxonomy" | "images" | "authors" | "updated" | "canonical" | "noindex") =>
    unmapped.push(
      speak(
        /* i18n: The WordPress import's plan lists, after “This site has nowhere to keep”, the WordPress details a collection
           has no field for: each is one item of that list, a noun phrase. {detail} picks which. */
        say(
          {
            id: "h7zkbo5y",
            defaultMessage:
              "{detail, select, seoTitles {SEO titles (the page title is used instead)} taxonomy {categories and tags} images {featured images} authors {authors} updated {last-changed dates} canonical {canonical addresses set in the SEO plugin} other {“hide from search engines” settings}}",
          },
          { detail }
        )
      )
    );

  if (!roles.seoTitle && items.some((item) => item.seo.title)) nowhere("seoTitles");
  if (!roles.tags && !roles.categories && items.some((item) => item.tagIds.length || item.categoryIds.length)) nowhere("taxonomy");
  if (!roles.image && items.some((item) => item.featuredMediaId)) nowhere("images");
  if (!roles.author && items.some((item) => item.authorId)) nowhere("authors");
  if (!roles.updated && items.some((item) => item.modified)) nowhere("updated");
  if (!roles.canonical && items.some((item) => item.seo.canonical)) nowhere("canonical");
  if (!roles.noindex && items.some((item) => item.seo.noindex)) nowhere("noindex");
  return {
    target: {
      collection: collection.id,
      label: collection.label,
      fields: [...fields, ...contentField(content)],
      content,
      unmapped,
    },
    roles,
  };
}

// ─────────────────────────────────────────────────────────── slugs & urls

export function toSlug(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9/]+/g, "-")
    .split("/")
    .map((segment) => segment.replace(/^-+|-+$/g, ""))
    .filter(Boolean)
    .join("/");
}

function extensionFor(collection: Collection): string {
  const fromPattern = /\.\{?([a-z0-9]+)/i.exec(collection.pattern ?? "")?.[1];

  if (fromPattern) return fromPattern;
  return collection.format === "mdx" ? "mdx" : collection.format === "markdown" ? "md" : collection.format;
}

function nests(collection: Collection): boolean {
  return (collection.pattern ?? "**/*").includes("**");
}

function pathFor(collection: Collection, slug: string): string {
  const base = collection.path.replace(/\/+$/, "");

  return `${base && base !== "." ? `${base}/` : ""}${slug}.${extensionFor(collection)}`;
}

function urlFor(collection: Collection, slug: string): string | null {
  if (!collection.url) return null;
  const url = collection.url.replace(/\{slug\}/g, slug === "index" ? "" : slug).replace(/\/{2,}/g, "/");

  return url.startsWith("/") ? url : `/${url}`;
}

// ─────────────────────────────────────────────────────────── values

function dateValue(field: Field, item: WordPressItem, which: "date" | "modified"): string | undefined {
  const iso = which === "date" ? item.date : item.modified;
  const local = which === "date" ? item.dateLocal : undefined;

  if (!iso) return undefined;
  if (field.type === "date") return (local || iso).slice(0, 10);
  if (field.type === "datetime") return iso.endsWith("Z") || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}`;
  return (local || iso).slice(0, 10);
}

/** REST excerpts are generated when the author didn't write one; those end in "[…]" and make a poor description. */
function manualExcerpt(item: WordPressItem): string {
  const text = htmlToText(item.excerpt);

  if (!text) return "";
  if (item.contentForm === "rendered" && (/\[(…|&hellip;|\.\.\.)\]\s*$/.test(text) || /(…|\.\.\.)\s*(continue reading|read more).*$/i.test(text))) return "";
  return text;
}

function getPath(data: Record<string, unknown>, path: string[]): unknown {
  return path.reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), data);
}

function hashOf(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

function names(ids: number[], wp: WordPressSite): string[] {
  return ids
    .map((id) => wp.terms.find((term) => term.id === id))
    .filter((term) => term && term.slug !== "uncategorized" && term.slug !== "uncategorised")
    .map((term) => term!.name)
    .filter(Boolean);
}

function uniqueCaseless(values: string[]): string[] {
  const seen = new Set<string>();

  return values.filter((value) => {
    const key = value.toLowerCase();

    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const FORM_SHORTCODES = /^(contact-form-7|contact-form|wpforms|gravityform|gravityforms|ninja_form|ninja_forms|formidable|caldera_form|forminator_form|fluentform|wpcf7|mc4wp_form)$/;
const MEMBER_SHORTCODES = /^(restrict|members_only|mepr-|pmpro_|members_access|swpm_|rcp_|um_loggedin|wlm_)/;
const SHOP_SHORTCODES = /^(products?|product_page|add_to_cart|woocommerce_|shop_messages|recent_products|featured_products|sale_products|edd_|purchase_link|download_checkout)/;
const SEARCH_SHORTCODES = /^(search|searchform|wpdreams_ajaxsearchlite|ivory-search)$/;

// ─────────────────────────────────────────────────────────── the plan

export function planImport(wp: WordPressSite, model: SiteModel, options: PlanOptions = {}): ImportPlan {
  const only = new Set(options.only ?? ["posts", "pages", "media"]);
  const questions: PlanQuestion[] = [];
  const skipped: SkippedItem[] = [];
  const byId = (id: string | undefined) => model.collections.find((collection) => collection.id === id);
  const wanted = (item: WordPressItem) => (item.type === "post" ? only.has("posts") : item.type === "page" ? only.has("pages") : Boolean(options.types?.[item.type]));
  const sinceOk = (item: WordPressItem) => {
    if (!options.since) return true;
    const threshold = Date.parse(options.since);

    return Number.isNaN(threshold) || Math.max(Date.parse(item.date) || 0, Date.parse(item.modified ?? "") || 0) >= threshold;
  };
  let candidates = wp.items.filter((item) => wanted(item) && sinceOk(item));

  if (options.limit) {
    const kept: WordPressItem[] = [];

    for (const type of new Set(candidates.map((item) => item.type))) {
      kept.push(...candidates.filter((item) => item.type === type).sort((a, b) => b.date.localeCompare(a.date)).slice(0, options.limit));
    }
    candidates = kept;
  }

  // Where posts and pages go.
  let postsCollection: Collection | undefined;
  let pagesCollection: Collection | undefined;
  const hasPosts = candidates.some((item) => item.type === "post");
  const hasPages = candidates.some((item) => item.type === "page");

  if (options.postsCollection) {
    postsCollection = byId(options.postsCollection);
    if (!postsCollection || postsCollection.kind !== "entries" || !postsCollection.create) {
      const offered = postCandidates(model).length ? postCandidates(model) : model.collections.filter((c) => c.kind === "entries" && c.create);

      // i18n: A question in the WordPress import's plan. {name} is the collection id someone asked for (a collection is a kind of content on this site, such as a blog).
      questions.push(question("posts-collection", say({ id: "qxo5g004", defaultMessage: "There's no collection called “{name}” that can take new posts. Which collection should posts go into?" }, { name: options.postsCollection }), optionsFor(offered), likelyCollection(offered, POSTS_NAMES)));
      postsCollection = undefined;
    }
  } else if (hasPosts) {
    const found = postCandidates(model);

    if (found.length === 1) postsCollection = found[0];
    else {
      const all = model.collections.filter((collection) => collection.kind === "entries" && collection.create && collection.body);

      const offered = found.length > 1 ? found : all;
      // i18n: A question in the WordPress import's plan. {collections} is two or more collection names joined as a list with “or” (“Blog or News”).
      const choose = say({ id: "w39blcpp", defaultMessage: "Posts could go into {collections}. Which one should they go into?" }, { collections: listOf(found.map((c) => c.label), "or", "every") });
      // i18n: A question in the WordPress import's plan. A collection is a kind of content on this site.
      const none = say({ id: "pt38bq1p", defaultMessage: "No collection on this site looks like a blog (one with a date and a body). Which collection should posts go into?" });

      questions.push(
        question(
          "posts-collection",
          found.length > 1 ? choose : none,
          optionsFor(offered),
          likelyCollection(offered, POSTS_NAMES)
        )
      );
    }
  }
  if (options.pagesCollection) {
    pagesCollection = byId(options.pagesCollection);
    if (!pagesCollection || pagesCollection.kind !== "entries" || !pagesCollection.create) {
      const offered = pageCandidates(model, postsCollection?.id);

      // i18n: A question in the WordPress import's plan. {name} is the collection id someone asked for (a collection is a kind of content on this site).
      questions.push(question("pages-collection", say({ id: "u66q9233", defaultMessage: "There's no collection called “{name}” that can take new pages. Which collection should pages go into?" }, { name: options.pagesCollection }), optionsFor(offered), likelyCollection(offered, PAGES_NAMES)));
      pagesCollection = undefined;
    }
  } else if (hasPages) {
    const found = pageCandidates(model, postsCollection?.id);
    const rooted = found.filter((collection) => collection.url === "/{slug}/" || collection.url === "/{slug}");

    if (rooted.length === 1) pagesCollection = rooted[0];
    else if (found.length === 1) pagesCollection = found[0];
    else {
      const offered = found.length > 1 ? found : model.collections.filter((collection) => collection.kind === "entries" && collection.create);
      // i18n: A question in the WordPress import's plan. {collections} is two or more collection names joined as a list with “or” (“Pages or Landing pages”).
      const choose = say({ id: "azf94rji", defaultMessage: "Pages could go into {collections}. Which one should they go into?" }, { collections: listOf(found.map((c) => c.label), "or", "every") });
      // i18n: A question in the WordPress import's plan. A collection is a kind of content on this site.
      const none = say({ id: "lddammnn", defaultMessage: "No collection on this site looks like a place for pages. Which collection should pages go into?" });

      questions.push(
        question(
          "pages-collection",
          found.length > 1 ? choose : none,
          optionsFor(offered),
          likelyCollection(offered, PAGES_NAMES)
        )
      );
    }
  }

  const targets = new Map<string, { collection: Collection; target: CollectionTarget; roles: RoleMap }>();
  const targetOf = (collection: Collection | undefined) => {
    if (!collection) return null;
    if (!targets.has(collection.id)) targets.set(collection.id, { collection, ...targetFor(collection, wp) });
    return targets.get(collection.id)!;
  };
  const posts = targetOf(postsCollection);
  const pages = targetOf(pagesCollection);
  const typeTargets: Record<string, CollectionTarget> = {};

  for (const [type, collectionId] of Object.entries(options.types ?? {})) {
    const collection = byId(collectionId);

    if (!collection || collection.kind !== "entries" || !collection.create) {
      const offered = model.collections.filter((c) => c.kind === "entries" && c.create);

      // i18n: A question in the WordPress import's plan. {type} is a WordPress content type's id (such as “portfolio”); {name} is the collection id someone asked for.
      questions.push(question(`type:${type}`, say({ id: "z0c91txi", defaultMessage: "Which collection should “{type}” items go into? There's no collection called “{name}” that can take them." }, { type, name: collectionId }), optionsFor(offered), offered[0]?.id));
      continue;
    }
    typeTargets[type] = targetOf(collection)!.target;
  }
  const destination = (item: WordPressItem) => {
    if (item.type === "post") return posts;
    if (item.type === "page") return pages;
    const id = options.types?.[item.type];

    return id && typeTargets[item.type] ? targets.get(id) ?? null : null;
  };

  // Slugs and new addresses first, so links between imported items can be rewritten.
  const pageById = new Map(wp.items.filter((item) => item.type === "page").map((item) => [item.id, item]));
  const taken = new Map<string, number>();
  const slugs = new Map<WordPressItem, string>();
  const linkMap = new Map<string, string>();
  const idMap = new Map<number, string>();

  for (const item of candidates) {
    const target = destination(item);

    if (!target) continue;
    let slug = toSlug(item.slug) || toSlug(item.title) || `${item.type}-${item.id}`;

    if (item.type === "page") {
      // The front page lives at the site's own address (which may be a sub-folder, /news/).
      const front = pathKey(oldPath(item.link, wp.siteUrl) ?? "") === pathKey(oldPath(`${wp.siteUrl}/`, wp.siteUrl) ?? "/");

      if (front && (target.collection.url === "/{slug}/" || target.collection.url === "/{slug}")) slug = "index";
      else if (nests(target.collection)) {
        const chain: string[] = [slug];
        let parent = item.parentId ? pageById.get(item.parentId) : undefined;

        for (let guard = 0; parent && guard < 8; guard += 1) {
          chain.unshift(toSlug(parent.slug) || `page-${parent.id}`);
          parent = parent.parentId ? pageById.get(parent.parentId) : undefined;
        }
        slug = chain.join("/");
      }
    }
    slug = slug.replace(/\/+/g, "/");
    const key = `${target.collection.id}:${slug}`;
    const count = taken.get(key) ?? 0;

    taken.set(key, count + 1);
    if (count > 0) slug = `${slug}-${count + 1}`;
    slugs.set(item, slug);
    const url = urlFor(target.collection, slug);

    if (url) {
      const path = oldPath(item.link, wp.siteUrl);

      if (path) linkMap.set(pathKey(path), url);
      idMap.set(item.id, url);
    }
  }
  /** A link into the old site → the new address of what it points at, when that was imported. */
  const resolveLink = (url: string): string | null => {
    try {
      const parsed = new URL(url);
      const id = Number(parsed.searchParams.get("p") ?? parsed.searchParams.get("page_id") ?? Number.NaN);

      if (Number.isInteger(id) && idMap.has(id)) return `${idMap.get(id)!}${parsed.hash}`;
      const found = linkMap.get(pathKey(parsed.pathname));

      return found ? `${found}${parsed.hash}` : null;
    } catch {
      return null;
    }
  };

  const items: PlannedItem[] = [];
  const rebuilds: RebuildBrief[] = [];
  const features = new Map<FeatureNote["feature"], FeatureNote>();
  const feature = (key: FeatureNote["feature"], title: Said, where: string, advice: Said) => {
    const note = features.get(key) ?? { feature: key, title: speak(title), where: [], advice: speak(advice) };

    if (where && !note.where.includes(where)) note.where.push(where);
    features.set(key, note);
  };
  const mediaById = new Map(wp.media.map((media) => [media.id, media]));
  /** Required author fields pointing at people this site doesn't have yet: one question per field, naming everyone unmatched. */
  const authorQuestions = new Map<string, { collection: Collection; field: Field; options: PlanQuestion["options"]; names: Set<string> }>();

  for (const item of candidates) {
    const target = destination(item);
    const kind: "post" | "page" = item.type === "page" ? "page" : "post";

    // No destination yet: the plan's question covers it.
    if (!target) continue;
    const { collection, roles } = target;
    const skip = (reason: Said) =>
      skipped.push({
        sourceId: item.id,
        title: item.title || speak(UNTITLED),
        kind,
        oldUrl: item.link,
        reason: speak(reason),
      });

    if (item.passwordProtected) {
      // i18n: Why one WordPress item wasn't imported. A static site is one built ahead of time, with no server code of its own.
      skip(say({ id: "o8klm93s", defaultMessage: "It's password-protected on WordPress, and a static site can't put a page behind a password, so it wasn't imported." }));
      continue;
    }
    const published = item.status === "publish";

    if (!published && !roles.draft) {
      /* i18n: Why one WordPress item wasn't imported. {status} is what WordPress has it as; {collection} is the name of a
         collection of this site (a kind of content, such as Blog). */
      skip(say({ id: "qoko66tl", defaultMessage: "It isn't published on WordPress ({status, select, future {it's scheduled} private {it's private} other {it's a draft}}), and {collection} has no draft setting, so importing it would publish it." }, { status: item.status, collection: collection.label }));
      continue;
    }
    if (target.target.content.kind === "none") {
      // i18n: Why one WordPress item wasn't imported. {collection} is the name of a collection of this site (a kind of content); {kind} says whether the item is a page or a post.
      skip(say({ id: "x9ksgp04", defaultMessage: "{kind, select, page {{collection} has no place for the text of a page (no body and no plain-text section).} other {{collection} has no place for the text of a post (no body and no plain-text section).}}" }, { kind, collection: collection.label }));
      continue;
    }
    const slug = slugs.get(item)!;
    const conversion = convertItem(item, wp, { resolveLink, mdx: collection.format === "mdx" });
    const notes: ItemNote[] = [];
    const derived: ItemNote[] = [];
    const data: Record<string, unknown> = {};
    const set = (role: Role, value: unknown) => {
      const ref = roles[role];

      if (!ref || value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) return false;
      setPath(data, ref.path, value);
      return true;
    };
    const title = item.title || (item.slug ? item.slug.replace(/-/g, " ") : "Untitled");

    if (!item.title) {
      // i18n: A note on one imported item, in the WordPress import's report. Its address is the WordPress address it had.
      notes.push(itemNote("untitled", say({ id: "byy2uvhk", defaultMessage: "It had no title on WordPress; one was made from its address." })));
    }
    set("title", title);
    if (item.seo.title && item.seo.title !== title) set("seoTitle", item.seo.title);
    const excerpt = manualExcerpt(item);
    const teaser = conversion.teaser ? summarize(conversion.teaser, 300) : "";
    const summary = summarize(conversion.markdown);

    if (roles.seoDescription) {
      set("seoDescription", item.seo.description);
      if (roles.description) {
        const value = excerpt || teaser || summary;

        if (set("description", value) && !excerpt) derived.push(itemNote("description-written", writtenFrom(roles.description.field.label, teaser !== "" && value === teaser)));
      }
    } else if (roles.description) {
      const value = item.seo.description || excerpt || teaser || summary;

      if (set("description", value) && !item.seo.description && !excerpt) {
        const label = roles.description.field.label;
        const more = teaser !== "" && value === teaser;
        /* i18n: A note on one imported item, in the WordPress import's report. {field} is the name of a field of this site
           (such as Description); {source} says which part of the WordPress text it was written from. */
        const check = say({ id: "f3e4drjw", defaultMessage: "{source, select, more {{field} was written from the text before the “more” break — check it reads well in search results} other {{field} was written from the opening paragraph — check it reads well in search results}}" }, { field: label, source: more ? "more" : "opening" });

        derived.push(itemNote("description-written", check, writtenFrom(label, more)));
      }
    }
    if (roles.excerpt) set("excerpt", excerpt || teaser);
    if (roles.date) set("date", dateValue(roles.date.field, item, "date"));
    if (roles.updated && item.modified && item.modified.slice(0, 10) !== item.date.slice(0, 10)) set("updated", dateValue(roles.updated.field, item, "modified"));
    const author = wp.authors.find((entry) => entry.id === item.authorId) ?? (item.authorName ? { id: 0, slug: toSlug(item.authorName), name: item.authorName } : undefined);

    if (author && roles.author) {
      const field = roles.author.field;
      const refCollection = field.type === "reference" ? field.collection : field.of?.type === "reference" ? field.of.collection : undefined;

      if (refCollection) {
        const entries = options.context?.entries[refCollection] ?? [];
        const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
        const match = entries.find((entry) => normalize(entry.title) === normalize(author.name) || entry.slug === toSlug(author.name) || (author.slug && entry.slug === author.slug));

        const people = model.collections.find((c) => c.id === refCollection)?.label ?? refCollection;
        const given = options.defaults?.[collection.id]?.[roles.author.path[0]!];

        if (match) set("author", field.type === "list" ? [match.slug] : match.slug);
        else if (given === undefined && field.required && entries.length) {
          // Nobody here by that name, and every entry needs an author: ask, and plan with the likely answer meanwhile.
          const id = `default:${collection.id}.${roles.author.path.join(".")}`;
          const open = authorQuestions.get(id) ?? { collection, field, options: entries.map((entry) => ({ value: entry.slug, label: entry.title })), names: new Set<string>() };

          open.names.add(author.name);
          authorQuestions.set(id, open);
          set("author", field.type === "list" ? [entries[0]!.slug] : entries[0]!.slug);
          notes.push(itemNote("author-credited", creditedTo(author.name, people)));
        } else if (given === undefined) {
          // i18n: A note on one imported item, in the WordPress import's report. {name} is a person's name on WordPress; {people} is the name of the collection of people on this site (such as Authors).
          notes.push(itemNote("author-left-empty", say({ id: "epfdtjo7", defaultMessage: "The author “{name}” isn't in {people}, so the author was left empty." }, { name: author.name, people })));
        } else notes.push(itemNote("author-credited", creditedTo(author.name, people)));
      } else {
        set("author", field.type === "tags" || field.type === "list" ? [author.name] : author.name);
      }
    }
    const categories = names([...(item.primaryCategoryId ? [item.primaryCategoryId] : []), ...item.categoryIds], wp);
    const tags = names(item.tagIds, wp);
    const listy = (field: Field) => field.type === "tags" || field.type === "list";
    const allowed = (field: Field, values: string[]) => (field.type === "select" && field.options ? values.filter((value) => field.options!.includes(value)) : values);

    if (roles.tags && roles.categories) {
      set("tags", uniqueCaseless(tags));
      const field = roles.categories.field;
      const values = allowed(field, uniqueCaseless(categories));

      set("categories", listy(field) ? values : values[0]);
      if (field.type === "select" && categories.length && !values.length) {
        // i18n: A note on one imported item, in the WordPress import's report. {categories} is its WordPress categories, separated by commas; {field} is the name of a field of this site.
        notes.push(itemNote("categories-not-choices", say({ id: "ou2nc4an", defaultMessage: "Its categories ({categories}) aren't among the choices for {field}." }, { categories: categories.join(", "), field: field.label })));
      }
    } else if (roles.tags) {
      set("tags", uniqueCaseless([...categories, ...tags]));
    } else if (roles.categories) {
      const field = roles.categories.field;
      const values = allowed(field, uniqueCaseless([...categories, ...tags]));

      set("categories", listy(field) ? values : values[0]);
    }
    // Featured image: the post's own, else the first image in its text.
    const featured = item.featuredMediaId ? mediaById.get(item.featuredMediaId) : undefined;
    const firstBody = conversion.media.find((entry) => /\.(jpe?g|png|gif|webp|avif|svg)(\?|$)/i.test(entry.url));
    const imageFields: PlannedItem["imageFields"] = [];
    const media: MediaRef[] = [];

    if (roles.image) {
      const field = roles.image.field;
      // The first image in the text stands in only where an image is required; an optional one stays empty rather than guessed.
      const candidatesList = [featured?.url, field.required ? firstBody?.url : undefined].filter((url): url is string => Boolean(url));

      if (candidatesList.length) {
        const objectField = field.type === "object" ? field.fields?.find((f) => /^(src|url|image|path)$/i.test(f.key)) : undefined;
        const altInObject = field.type === "object" ? field.fields?.find((f) => /^alt$/i.test(f.key)) : undefined;
        const alt = featured?.alt || (featured ? "" : firstBody?.alt) || "";

        if (objectField) set("image", { [objectField.key]: candidatesList[0], ...(altInObject && alt ? { [altInObject.key]: alt } : {}) });
        else set("image", candidatesList[0]);
        imageFields.push({ field: [...roles.image.path, ...(objectField ? [objectField.key] : [])].join("."), candidates: candidatesList, required: field.required, ...(roles.imageAlt ? { altField: roles.imageAlt.path.join(".") } : {}) });
        if (!featured) {
          // i18n: A note on one imported item, in the WordPress import's report, and the heading over every item it applies to.
          derived.push(itemNote("image-from-text", say({ id: "bvydj39d", defaultMessage: "The featured image is the first image in the text (WordPress had none set)" })));
        }
        if (roles.imageAlt && alt) set("imageAlt", alt);
        for (const url of candidatesList) media.push({ url, role: "featured", ...(alt ? { alt } : {}) });
      } else if (field.required) {
        const fallback = options.defaults?.[collection.id]?.[roles.image.path[0]!];

        if (fallback === undefined) {
          /* i18n: Why one WordPress item wasn't imported. {singular} is what one entry of the collection is called (such as
             post); {collection} is the collection's name (such as Blog). */
          skip(say({ id: "xo2xsz2g", defaultMessage: "Every {singular} in {collection} needs an image, and this one has none on WordPress (no featured image, no image in the text). Give it a featured image on WordPress, then import again to bring it over." }, { singular: collection.singular, collection: collection.label }));
          continue;
        }
        setPath(data, roles.image.path, fallback);
        // i18n: A note on one imported item, in the WordPress import's report.
        notes.push(itemNote("default-image", say({ id: "z7by5us4", defaultMessage: "It had no image on WordPress, so it uses the default image given for the import." })));
      }
    }
    if (roles.draft) {
      const field = roles.draft.field;

      if (field.type === "boolean") set("draft", roles.draft.inverse ? published : !published);
      else if (field.options) {
        const value = published ? field.options.find((option) => /publish|live|public/i.test(option)) : field.options.find((option) => /draft/i.test(option));

        if (value) set("draft", value);
      }
      if (!published) {
        // A code each, so the report groups scheduled, private and draft posts apart.
        const code = item.status === "future" ? "scheduled" : item.status === "private" ? "private" : "draft";

        // i18n: A note on one imported item, in the WordPress import's report. {status} is what WordPress has it as.
        notes.push(itemNote(code, say({ id: "nchxkb76", defaultMessage: "{status, select, future {It's scheduled on WordPress, so it's marked as a draft here.} private {It's private on WordPress, so it's marked as a draft here.} other {It's a draft on WordPress, so it's marked as a draft here.}}" }, { status: item.status })));
      }
    }
    if (item.seo.canonical && !samePath(oldPath(item.seo.canonical, wp.siteUrl) ?? "", oldPath(item.link, wp.siteUrl) ?? "") && set("canonical", item.seo.canonical)) {
      // i18n: A note on one imported item, in the WordPress import's report. A canonical address tells search engines which address is the real one.
      notes.push(itemNote("canonical-kept", say({ id: "l3fdng53", defaultMessage: "Its SEO plugin pointed search engines at another address; that canonical address was kept." })));
    }
    if (item.seo.noindex) {
      if (!set("noindex", true)) {
        // i18n: A note on one imported item, in the WordPress import's report.
        notes.push(itemNote("noindex-lost", say({ id: "gyrbrs9k", defaultMessage: "WordPress hid it from search engines, and this site has no field for that — it will be visible to search engines here." })));
      }
    }
    if (roles.slug) set("slug", slug.split("/").pop());
    // Values the site requires that WordPress has nothing for.
    const content = target.target.content;
    const missing = uncoveredRequired(collection, roles, content.kind === "section" ? content.field : null).filter((field) => !(field.key in data));
    const defaults = options.defaults?.[collection.id] ?? {};
    const stillMissing: string[] = [];

    for (const field of missing) {
      if (field.key in defaults) data[field.key] = defaults[field.key]!;
      else stillMissing.push(field.label || field.key);
    }
    for (const [key, value] of Object.entries(defaults)) if (!(key in data) && collection.fields.some((field) => field.key === key)) data[key] = value;
    if (stillMissing.length) {
      /* i18n: Why one WordPress item wasn't imported. {singular} is what one entry of the collection is called (such as post);
         {collection} is the collection's name; {fields} is the names of the fields it lacks, each in quotes, as a list;
         {count} is how many. --default {key}=… is a command-line option: keep it as written. */
      skip(say({ id: "jexc2ukc", defaultMessage: "{count, plural, =1 {Every {singular} in {collection} needs {fields}, and WordPress has nothing to fill it with. Give a value for every import (--default {key}=…) or add it by hand afterwards.} other {Every {singular} in {collection} needs {fields}, and WordPress has nothing to fill them with. Give a value for every import (--default {key}=…) or add it by hand afterwards.}}" }, { count: stillMissing.length, singular: collection.singular, collection: collection.label, fields: listOf(stillMissing.map((name) => speak(quoted(name))), "and", "every"), key: missing[0]!.key }));
      continue;
    }
    // A page whose WordPress content is empty is drawn by the theme (a blog index, a query loop): nothing to bring.
    if (!conversion.markdown.trim() && !conversion.outline?.sections.length) {
      // i18n: Why one WordPress page wasn't imported. The theme is WordPress's design for the site.
      skip(say({ id: "r7sk14sa", defaultMessage: "It has no content of its own on WordPress — the theme fills that page in (a list of posts, for example) — so there's nothing to import. This site's own pages do that job." }));
      continue;
    }
    // Every value the site requires must be there, or its build would fail.
    const empty = collection.fields.filter((field) => field.required && field.type !== "blocks" && field.default === undefined && !field.hidden && (data[field.key] === undefined || data[field.key] === "") && !(content.kind === "section" && field.key === content.field));

    if (empty.length) {
      /* i18n: Why one WordPress item wasn't imported. {singular} is what one entry of the collection is called (such as post);
         {collection} is the collection's name; {fields} is the names of the fields left empty, each in quotes, as a list;
         {count} is how many. --default {key}=… is a command-line option: keep it as written. */
      skip(say({ id: "klmi2i8g", defaultMessage: "{count, plural, =1 {Every {singular} in {collection} needs {fields}, and this one has nothing to fill it with on WordPress. Give a value for every import (--default {key}=…) or add it by hand afterwards.} other {Every {singular} in {collection} needs {fields}, and this one has nothing to fill them with on WordPress. Give a value for every import (--default {key}=…) or add it by hand afterwards.}}" }, { count: empty.length, singular: collection.singular, collection: collection.label, fields: listOf(empty.map((field) => speak(quoted(field.label || field.key))), "and", "every"), key: empty[0]!.key }));
      continue;
    }
    // Content: the body, or one prose section.
    let body = "";

    if (content.kind === "body") body = conversion.markdown;
    else if (content.kind === "section") data[content.field] = [{ [content.discriminator]: content.blockType, [content.textField]: conversion.markdown }];
    for (const entry of conversion.media) if (!media.some((ref) => ref.url === entry.url)) media.push({ url: entry.url, role: "body", ...(entry.alt ? { alt: entry.alt } : {}) });
    for (const url of conversion.files) media.push({ url, role: "link" });
    // What needs a person.
    const shortcodes = [...new Set(conversion.shortcodes)];
    const where = `${title}${urlFor(collection, slug) ? ` (${urlFor(collection, slug)})` : ""}`;

    if (conversion.forms || shortcodes.some((name) => FORM_SHORTCODES.test(name))) {
      feature(
        "forms",
        FEATURE_TITLES.forms,
        where,
        // i18n: Advice in the WordPress import's plan and report under the heading Forms, for pages that had a form. A static site is one built ahead of time, with no server code of its own.
        say({ id: "qcqn9yxw", defaultMessage: "A static site can't receive form entries by itself. Connect a form service (many hosts include one) or use an email link; the form's place is marked in the page." })
      );
    }
    if (shortcodes.some((name) => MEMBER_SHORTCODES.test(name))) {
      // i18n: Advice in the WordPress import's plan and report under the heading Members-only content, for pages that had it.
      feature("membership", FEATURE_TITLES.membership, where, say({ id: "ajq9upmv", defaultMessage: "A static site can't hide pages behind a login. Keep that content on a membership service, or publish it openly if it no longer needs protecting." }));
    }
    if (shortcodes.some((name) => SHOP_SHORTCODES.test(name))) {
      // i18n: Advice in the WordPress import's plan and report under the heading Shop features, for pages that had them.
      feature("e-commerce", FEATURE_TITLES["e-commerce"], where, say({ id: "c0xes79g", defaultMessage: "Products, carts and checkout need a shop service; this import doesn't bring them across. Link to the shop, or embed a shop provider's buy buttons." }));
    }
    if (shortcodes.some((name) => SEARCH_SHORTCODES.test(name)) || /wp-block-search/.test(item.content)) {
      // i18n: Advice in the WordPress import's plan and report under the heading Site search.
      feature("search", FEATURE_TITLES.search, where, say({ id: "aeqis8qd", defaultMessage: "Search needs a static search index or a search service; the search box was left out." }));
    }
    if (conversion.scriptsRemoved) {
      // i18n: Advice in the WordPress import's plan and report under the heading Scripts in content.
      feature("scripts", FEATURE_TITLES.scripts, where, say({ id: "ce3y5gcx", defaultMessage: "Scripts pasted into content (tracking codes, widgets) were removed; add the ones still needed to the site's layout instead." }));
    }
    if (conversion.dynamicBlocks.length) {
      const blocks = conversion.dynamicBlocks;
      /* i18n: A note on one imported page, in the WordPress import's report. {name} is a WordPress block's name; {blocks} is
         two or more block names, each in quotes, as a list; {count} is how many. */
      const said = say({ id: "mn3fwo2v", defaultMessage: "{count, plural, =1 {WordPress generated a “{name}” block here when the page was shown; it has no content of its own, so its place is marked in the page.} other {WordPress generated # blocks here when the page was shown ({blocks}); they have no content of their own, so their places are marked in the page.}}" }, { count: blocks.length, name: blocks[0]!, blocks: listOf(blocks.map((name) => speak(quoted(name))), "and", "last") });

      notes.push(itemNote("dynamic-blocks", said));
    }
    if (conversion.missingReusable.length) {
      // i18n: A note on one imported page, in the WordPress import's report. A reusable block is a piece WordPress keeps once and shows on many pages.
      notes.push(itemNote("reusable-block", say({ id: "i4e0yjsr", defaultMessage: "It used a reusable block that wasn't in the export; its place is marked in the page." })));
    }
    if (conversion.builderModules.length) {
      // i18n: A note on one imported page, in the WordPress import's report. {modules} is the page builder's module names, separated by commas.
      notes.push(itemNote("builder-modules", say({ id: "yh8nbhg7", defaultMessage: "Page-builder modules without a direct equivalent ({modules}) were imported as their text." }, { modules: [...new Set(conversion.builderModules)].join(", ") })));
    }
    if (item.commentCount) {
      // i18n: A note on one imported item, in the WordPress import's report. {count} is how many comments it had on WordPress.
      notes.push(itemNote("comments", say({ id: "jsx4503l", defaultMessage: "{count, plural, one {It had # comment, which weren't imported.} other {It had # comments, which weren't imported.}}" }, { count: item.commentCount })));
    }
    const newUrl = urlFor(collection, slug);
    const path = pathFor(collection, slug);
    const planned: PlannedItem = {
      sourceId: item.id,
      sourceType: item.type,
      kind,
      title,
      status: item.status,
      oldUrl: item.link,
      collection: collection.id,
      slug,
      path,
      newUrl,
      data: data as { [key: string]: JsonValue },
      body,
      imageFields,
      media,
      derived,
      hash: hashOf({ collection: collection.id, slug, data, body }),
      embeds: conversion.embeds,
      shortcodes,
      ...(conversion.builder ? { builder: conversion.builder } : {}),
      ...(conversion.outline ? { outline: conversion.outline } : {}),
      notes,
      externalLinks: conversion.unresolvedLinks,
      seo: {
        title: item.seo.title && item.seo.title !== title ? (roles.seoTitle ? "kept" : "not-kept") : null,
        description: !(roles.description || roles.seoDescription) ? null : item.seo.description ? "seo" : excerpt ? "excerpt" : "written",
        canonical: Boolean(roles.canonical && getPath(data, roles.canonical.path)),
      },
    };

    items.push(planned);
    if (conversion.outline && conversion.builder && conversion.outline.sections.length) {
      const sections = blocksField(collection);

      if (sections?.blocks?.length) {
        rebuilds.push(buildRebuildBrief({ title, path, url: newUrl, builder: conversion.builder, outline: conversion.outline, blocks: sections.blocks, blocksLabel: `${sections.label.toLowerCase()}`, discriminator: sections.discriminator ?? "type" }));
      } else {
        // i18n: A note on one imported page, in the WordPress import's report. Sections are the blocks a page of this site can be built from.
        notes.push(itemNote("builder-as-text", say({ id: "wmknbek4", defaultMessage: "It was made with a page builder; this site's pages aren't built from sections, so it was imported as text." })));
      }
    }
  }

  for (const [id, open] of authorQuestions) {
    const names = [...open.names];

    questions.push(
      question(
        id as PlanQuestion["id"],
        /* i18n: A question in the WordPress import's plan. {names} is one or more people's names (two or more joined as a
           list with “and”); {count} is how many. {field} is the name of a field of this site that holds the author;
           {collection} is the name of a collection of this site (such as Blog). */
        say(
          { id: "tc3tz3y6", defaultMessage: "{count, plural, =1 {WordPress names {names} as the author, but {field} in {collection} has to be someone already on this site. Who should {collection} entries be credited to?} other {WordPress names {names} as authors, but {field} in {collection} has to be someone already on this site. Who should {collection} entries be credited to?}}" },
          {
            count: names.length,
            names: listOf(names, "and", "last"),
            field: open.field.label || AUTHOR,
            collection: open.collection.label,
          }
        ),
        open.options,
        open.options[0]?.value
      )
    );
  }

  // Site-wide features.
  if (wp.commentCount > 0) {
    // i18n: Advice in the WordPress import's plan and report under the heading Comments. {count} is how many comments the WordPress site has.
    feature("comments", FEATURE_TITLES.comments, "", say({ id: "shwsng4o", defaultMessage: "{count, plural, one {The site has # comment. A static site has no comment system of its own: people add a hosted comment service, or close comments and keep the old ones in the WordPress export.} other {The site has # comments. A static site has no comment system of its own: people add a hosted comment service, or close comments and keep the old ones in the WordPress export.}}" }, { count: wp.commentCount }));
  }
  if (wp.features.includes("woocommerce") || wp.features.includes("e-commerce")) {
    // i18n: Advice in the WordPress import's plan and report under the heading Shop features, for a site with a shop plugin.
    feature("e-commerce", FEATURE_TITLES["e-commerce"], "", say({ id: "qtd3th5g", defaultMessage: "Products, carts and checkout need a shop service; this import doesn't bring products across." }));
  }
  if (wp.features.some((f) => f === "contact-form-7" || f === "wpforms" || f === "gravity-forms")) {
    // i18n: Advice in the WordPress import's plan and report under the heading Forms, for a site with a form plugin.
    feature("forms", FEATURE_TITLES.forms, "", say({ id: "ddkvob53", defaultMessage: "A static site can't receive form entries by itself. Connect a form service (many hosts include one) or use an email link." }));
  }
  if (wp.features.includes("membership")) {
    // i18n: Advice in the WordPress import's plan and report under the heading Members-only content, for a site with a membership plugin.
    feature("membership", FEATURE_TITLES.membership, "", say({ id: "e3ncy24o", defaultMessage: "A static site can't hide pages behind a login." }));
  }
  if (wp.features.includes("events")) {
    // i18n: Advice in the WordPress import's plan and report under the heading Events calendar.
    feature("events", FEATURE_TITLES.events, "", say({ id: "l7fb7sod", defaultMessage: "Events are a content type of their own on WordPress; import them as a custom type (they're listed below) or link to an events service." }));
  }
  if (wp.features.includes("wpml") || wp.features.includes("polylang")) {
    // i18n: Advice in the WordPress import's plan and report under the heading Translations (of the site's content into other languages).
    feature("multilingual", FEATURE_TITLES.multilingual, "", say({ id: "uxhr28bk", defaultMessage: "The site uses a translation plugin. This import reads the site's main language only; each other language needs its own import (or the site's own i18n setup)." }));
  }

  // Redirects for everything whose address changes.
  const redirects: Redirect[] = [];

  for (const planned of items) {
    const from = oldPath(planned.oldUrl, wp.siteUrl);

    if (!from || !planned.newUrl || samePath(from, planned.newUrl)) continue;
    if (planned.status !== "publish") continue;
    redirects.push({ from, to: planned.newUrl, title: planned.title });
  }

  const library: MediaRef[] = options.only?.includes("media") ? wp.media.map((media) => ({ url: media.url, role: "library" as const, ...(media.alt ? { alt: media.alt } : {}) })) : [];
  const mediaDirectory = options.mediaDirectory ?? model.media.dir;
  // What is left behind on purpose: a heading (what) and its reason (why), in the plan and the report.
  const left = (what: Said, why: Said, feature?: LeftBehind["feature"]): LeftBehind => ({ what: speak(what), why: speak(why), ...(feature ? { feature } : {}) });
  const notImported: ImportPlan["notImported"] = [
    // i18n: The WordPress import's list of what isn't brought over: why comments aren't. A static site is one built ahead of time, with no server code of its own.
    left(FEATURE_TITLES.comments, say({ id: "twep53se", defaultMessage: "A static site has no comment system; the comments stay in WordPress and its export." }), "comments"),
    left(
      // i18n: The WordPress import's list of what isn't brought over: a heading.
      say({ id: "ihgdee74", defaultMessage: "User accounts and passwords" }),
      // i18n: The WordPress import's list of what isn't brought over: why user accounts aren't.
      say({ id: "a7q92qel", defaultMessage: "Only authors' names come across. Logins don't exist on a static site." })
    ),
    left(
      // i18n: The WordPress import's list of what isn't brought over: a heading. The theme is WordPress's design for the site.
      say({ id: "ljtih5u8", defaultMessage: "The theme, menus and widgets" }),
      // i18n: The WordPress import's list of what isn't brought over: why the theme, menus and widgets aren't.
      say({ id: "usk6nc51", defaultMessage: "The new site has its own design and navigation; set up the menu in the site's navigation settings." })
    ),
    left(
      // i18n: The WordPress import's list of what isn't brought over: a heading.
      say({ id: "hb41hvlp", defaultMessage: "Plugin settings and data" }),
      // i18n: The WordPress import's list of what isn't brought over: why WordPress plugins aren't.
      say({ id: "z0hpb2y1", defaultMessage: "Plugins don't run on a static site. What they showed on pages is listed above where it needs a person." })
    ),
    left(
      // i18n: The WordPress import's list of what isn't brought over: a heading.
      say({ id: "wr6jm43w", defaultMessage: "Revisions and trashed items" }),
      // i18n: The WordPress import's list of what isn't brought over: why old revisions and trashed items aren't.
      say({ id: "p69mwzuv", defaultMessage: "Only the current version of each item is imported." })
    ),
  ];
  const offeredTypes = wp.postTypes.filter((type) => !options.types?.[type.slug]).map((type) => ({ slug: type.slug, name: type.name, ...(type.count !== undefined ? { count: type.count } : {}) }));
  // i18n: The WordPress import's list of what isn't brought over: why posts or pages weren't, when the import was told to leave them out.
  const notAsked = say({ id: "mazdywbb", defaultMessage: "Not asked for this time." });

  if (offeredTypes.length) {
    notImported.push(
      left(
        // i18n: The WordPress import's list of what isn't brought over: a heading. {types} is the names of WordPress content types, separated by commas.
        say({ id: "tmy712un", defaultMessage: "Other content types ({types})" }, { types: offeredTypes.map((type) => type.name).join(", ") }),
        // i18n: The WordPress import's list of what isn't brought over: why other content types aren't. A collection is a kind of content on this site.
        say({ id: "ir2idmjg", defaultMessage: "They're specific to plugins or the theme. Choose them by name to import them into a collection." })
      )
    );
  }
  if (!only.has("posts") && wp.items.some((item) => item.type === "post")) {
    // i18n: The WordPress import's list of what isn't brought over: a heading, WordPress's posts.
    notImported.push(left(say({ id: "aovy200l", defaultMessage: "Posts" }), notAsked));
  }
  if (!only.has("pages") && wp.items.some((item) => item.type === "page")) {
    // i18n: The WordPress import's list of what isn't brought over: a heading, WordPress's pages.
    notImported.push(left(say({ id: "wjc8ypnm", defaultMessage: "Pages" }), notAsked));
  }

  return {
    source: { siteUrl: wp.siteUrl, title: wp.title, kind: wp.source.kind },
    siteName: model.name,
    posts: posts?.target ?? null,
    pages: pages?.target ?? null,
    types: typeTargets,
    questions,
    items,
    skipped,
    library,
    mediaDirectory,
    datedMediaFolders: usesDatedFolders(options.context?.mediaPaths ?? [], model.media.dir),
    redirects,
    rebuilds,
    offeredTypes,
    notImported,
    features: [...features.values()],
  };
}
