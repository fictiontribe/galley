---
title: Media
description: Where Galley saves new images, which folders the media library shows, how files on disk map to the paths written into content, and the upload rules.
group: configuration
order: 4
---

This page is for developers. Galley's media library is the images, videos and documents in your repository — unless the site keeps new media in a bucket instead ([Media in a bucket](/docs/configuration/media-storage/)). Two questions decide how it works: which folder new files are written to, and what URL that folder is served from, so the path written into content (`/images/hero.webp`) is the one the site can load. The code is [`workspace/media.ts`]({repository}/blob/main/packages/core/src/workspace/media.ts).

## The settings

| Key | Default | Meaning |
| --- | --- | --- |
| `media.dir` | the first of `images`, `img`, `assets/images`, `assets/img`, `assets`, `media`, `uploads` inside the public folder; else the public folder's subfolder holding the most images (`public/imagery`); else `<public>/images` | Where uploads and generated images are saved, relative to the site root. |
| `media.publicPath` | `media.dir` without its first segment: `public/images` → `/images` | The URL prefix that folder is served from. |
| `media.roots` | `media.dir`, and the whole public folder at `/` | Every folder the library lists, each `{ "dir", "publicPath" }`. `media.dir` is always included. |

The public folder is the framework's: `public/` for Astro (or `publicDir` from its config), `static/` for Docusaurus, Hugo and SvelteKit. For the starter, detection finds:

```json
{
  "dir": "public/images",
  "publicPath": "/images",
  "roots": [
    { "dir": "public/images", "publicPath": "/images" },
    { "dir": "public", "publicPath": "/" }
  ]
}
```

## Changing it

When images live somewhere detection doesn't look, or are served from a different prefix:

```json galley.config.json
{
  "media": {
    "dir": "public/uploads/2026",
    "publicPath": "/uploads/2026",
    "roots": [
      { "dir": "public/uploads", "publicPath": "/uploads" },
      { "dir": "src/assets", "publicPath": "/src/assets" }
    ]
  }
}
```

Setting `media.dir` also adds `<dir>/**` to the content-mode write surface, so editors can save there. Roots that detection found are writable in content mode for image, video, PDF and Office files. Roots you add in `media.roots` are listed in the library but **not** added to the write surface — in the example above, `src/assets` can be browsed but nothing can be saved into it in content mode. Add a glob to `writable.content` if it should be ([Assistant instructions and build mode](/docs/configuration/assistant/#writable)).

## What the library holds

- **Types**: PNG, JPG, WebP, AVIF, GIF and SVG images (with their pixel size), PDFs, MP4 video, and Word, Excel and PowerPoint files (`.docx`, `.xlsx`, `.pptx`). Anything else is refused: *That kind of file can't be added to the media library. …*
- **Office files are downloads.** Galley reads what the file holds, not only its name, and refuses macros (`.docm`, `.xlsm`, `.pptm`, or a renamed one), the older `.doc`, `.xls` and `.ppt`, and files with a password. It never shows one on its own address, and a bucket sends one as a download. To let people pick one in the form, give the field the type `url` ([Collections and fields](/docs/configuration/collections/#a-field-that-holds-a-file)).
- **Uploads** are at most 25 MB. Raster images must actually parse as the type their name says: *That file doesn't look like a valid image.*
- **Names never overwrite.** The name is cleaned up (lowercase, hyphens), and a name already taken gets `-2`, `-3`… Uploads go only into a media folder: *Media can only be saved inside the site's media folders.*
- **Generated images** are held as candidates in a temporary folder until someone saves one; only then is it written to `media.dir`.

Like every other edit, a new image is an uncommitted file in the working tree until it is published, and it appears in the proof as a `media` change.

## Next

- [Media in a bucket](/docs/configuration/media-storage/): Cloudflare R2 or Amazon S3 instead of the repository.
- [Assistant instructions and build mode](/docs/configuration/assistant/).
- [Connect the assistant](/docs/reference/assistant/#images) — the image providers.
