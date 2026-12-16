import { useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import { OFFICE_TYPES } from "@galley/core/office-files";
import type { MediaItem } from "@galley/core/types";
import { api } from "@/lib/api";
import { sentences } from "@/lib/format";
import { useQuery } from "@/lib/query";
import { keys } from "@/lib/sync";
import { Button, EmptyState, ErrorState, Icon, Input, Skeleton, cx } from "@/ui";
import { MediaGrid } from "./MediaGrid";
import { choosable, filterMedia, sortMedia, type MediaKind } from "./mediaPaths";
import { UploadList, useFileDrop } from "./UploadList";
import { useUploads } from "./useUploads";
import { isStored } from "./storage/useMediaStorage";
import { notify } from "@/lib/stores/toasts";

/** What the file chooser offers: an image picker leaves out Office files. Their endings too, for a computer that doesn't know their types. */
const ACCEPT = "image/*,video/mp4,application/pdf";
const ACCEPT_ALL = [ACCEPT, ...Object.values(OFFICE_TYPES), ...Object.keys(OFFICE_TYPES).map((extension) => `.${extension}`)].join(",");

export interface MediaLibraryPaneProps {
  siteId: string;
  kind: MediaKind;
  selected: string | null;
  onSelect: (item: MediaItem | null) => void;
  onActivate?: (item: MediaItem) => void;
  /** Offered in the empty state ("Generate one"). */
  onGenerate?: () => void;
  /** Extra controls beside search (the type filter on the Media screen). */
  toolbar?: ReactNode;
  /** Only files kept in the bucket or Cloudflare Images that no page uses. */
  unusedOnly?: boolean;
  /** The file input, for a screen that has its own Upload button; without it the pane shows one. */
  fileInput?: RefObject<HTMLInputElement | null>;
  className?: string;
}

/** Search, upload (button, drop, paste) and the grid — shared by the Media screen and the picker. */
export function MediaLibraryPane({ siteId, kind, selected, onSelect, onActivate, onGenerate, toolbar, unusedOnly, fileInput: screenInput, className }: MediaLibraryPaneProps) {
  const intl = useIntl();
  const media = useQuery(keys.media(siteId), () => api("GET /api/sites/:siteId/media", { params: { siteId } }));
  const [query, setQuery] = useState("");
  const { tasks, upload, dismiss } = useUploads(siteId);
  const ownInput = useRef<HTMLInputElement>(null);
  const fileInput = screenInput ?? ownInput;
  const items = useMemo(() => filterMedia(sortMedia(media.data?.items ?? []), query, kind).filter((item) => !unusedOnly || (isStored(item) && item.used === false)), [media.data, query, kind, unusedOnly]);
  const problems = Object.values(media.data?.storeProblems ?? {});

  const add = async (files: File[]) => {
    const saved = await upload(files);
    const last = saved.filter((item) => choosable(item, kind)).pop();
    if (last) onSelect(last);
    // Say plainly where each file went once any went outside the site, or not where it would have.
    if (saved.some((item) => isStored(item) || item.placement)) {
      const lines = saved.map(
        (item) =>
          item.placement ??
          intl.formatMessage(
            // i18n: Toast body after an upload, one per file. {name} is the file's name; {place} is where it is kept (Cloudflare Images is a product name; the bucket is the site's storage bucket; the site is its repository).
            { id: "mwn9beez", defaultMessage: "{name} is in {place, select, images {Cloudflare Images} bucket {the bucket} other {the site}}." },
            { name: item.name, place: item.location ?? "other" },
          ),
      );
      notify({
        tone: "neutral",
        // i18n: Toast title after an upload. {count} is how many files; {name} is the file's name when there is one.
        title: intl.formatMessage({ id: "npwjwnf5", defaultMessage: "{count, plural, =1 {{name} uploaded} other {# files uploaded}}" }, { count: saved.length, name: saved[0]?.name ?? "" }),
        body: sentences(lines),
      });
    }
  };
  const { over, handlers } = useFileDrop((files) => void add(files));
  const total = media.data?.items.length ?? 0;

  let body;
  if (media.loading) {
    body = (
      <div className="app-media-grid" aria-busy="true">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="app-media-tile__skeleton" />
        ))}
      </div>
    );
  } else if (media.status === "error" && !media.data) {
    body = <ErrorState title={/* i18n: Error in the media library when its list of files can't be loaded. */ intl.formatMessage({ id: "l8o8z2w7", defaultMessage: "Couldn’t load the media" })} error={media.error} onRetry={() => void media.refetch()} />;
  } else if (total === 0) {
    body = (
      <EmptyState
        compact
        title={
          onGenerate
            ? /* i18n: Heading of the media library when the site has no files yet. */ intl.formatMessage({ id: "w9864fjs", defaultMessage: "No images yet." })
            : /* i18n: Heading of the file picker of a link field when the site's media has no files yet. */ intl.formatMessage({ id: "hszn8v2n", defaultMessage: "No files yet." })
        }
        body={
          onGenerate
            ? /* i18n: Under “No images yet.” in the media library. */ intl.formatMessage({ id: "k98qhyhx", defaultMessage: "Drop images here, or describe one and the assistant will make it." })
            : /* i18n: Under “No files yet.” in the file picker of a link field. */ intl.formatMessage({ id: "stlkxast", defaultMessage: "Drop a file here, or upload one, and it goes in media." })
        }
        actions={
          <>
            <Button variant="secondary" icon="upload" onClick={() => fileInput.current?.click()}>
              {/* i18n: Button in the empty media library that opens the file chooser. Short. */ intl.formatMessage({ id: "apjm7pg7", defaultMessage: "Upload" })}
            </Button>
            {onGenerate ? (
              <Button variant="quiet" onClick={onGenerate}>
                {/* i18n: Button in the empty media library that opens Generate an image. Short. */ intl.formatMessage({ id: "fdq2e1q3", defaultMessage: "Generate" })}
              </Button>
            ) : null}
          </>
        }
      />
    );
  } else if (items.length === 0 && unusedOnly) {
    body = (
      <EmptyState
        compact
        // i18n: Media library, when Not used on any page is ticked and every stored file is used.
        title={intl.formatMessage({ id: "tbnbdvkf", defaultMessage: "Every file in the bucket is used on a page." })}
        // i18n: Under “Every file in the bucket is used on a page.”
        body={intl.formatMessage({ id: "zpameoym", defaultMessage: "Files no page uses show here, so they can be removed." })}
      />
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        compact
        title={
          query
            ? /* i18n: Media library when a search finds nothing. {query} is what was typed. */ intl.formatMessage({ id: "wps5iaef", defaultMessage: "Nothing in media matches “{query}”." }, { query })
            : /* i18n: Media library when no file is of the kind chosen (images, videos, documents). */ intl.formatMessage({ id: "uyl7dc4z", defaultMessage: "Nothing of this kind in media." })
        }
        // i18n: Under the heading when the media library finds nothing.
        body={intl.formatMessage({ id: "fy3d3emt", defaultMessage: "Try a shorter word, or show everything." })}
        actions={
          <Button variant="secondary" onClick={() => setQuery("")}>
            {/* i18n: Button that empties the media library's search box. */ intl.formatMessage({ id: "tz31ike8", defaultMessage: "Clear search" })}
          </Button>
        }
      />
    );
  } else {
    body = <MediaGrid siteId={siteId} items={items} selected={selected} onSelect={onSelect} onActivate={onActivate} label={/* i18n: Screen reader name of the grid of files in the media library. */ intl.formatMessage({ id: "lwv5kgly", defaultMessage: "Media" })} />;
  }

  return (
    <div className={cx("app-library", over && "app-library--over", className)} {...handlers}>
      <div className="app-library__bar">
        <span className="app-library__search">
          <Icon name="search" />
          <Input size="sm" type="search" value={query} placeholder={/* i18n: Placeholder of the media library's search box. */ intl.formatMessage({ id: "c1sflt6r", defaultMessage: "Search media…" })} aria-label={/* i18n: Screen reader name of the media library's search box. */ intl.formatMessage({ id: "h4lo7zcd", defaultMessage: "Search media" })} onChange={(event) => setQuery(event.target.value)} />
        </span>
        {toolbar}
        <span className="g-toolbar__spacer" />
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={kind === "image" ? ACCEPT : ACCEPT_ALL}
          className="g-sr"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length) void add(files);
          }}
        />
        {screenInput ? null : (
          <Button size="sm" variant="secondary" icon="upload" onClick={() => fileInput.current?.click()}>
            {/* i18n: Button beside the media library's search box that opens the file chooser. Short. */ intl.formatMessage({ id: "z3u9qv1c", defaultMessage: "Upload" })}
          </Button>
        )}
      </div>
      <UploadList tasks={tasks} onDismiss={dismiss} />
      {problems.length ? (
        <p className="media-storage__note" role="status">
          <Icon name="warning" /> {sentences(problems)}
        </p>
      ) : null}
      <div className="app-library__body">{body}</div>
      {over ? (
        <div className="app-library__drop" aria-hidden="true">
          <span>{/* i18n: Shown over the media library while files are dragged over it. */ intl.formatMessage({ id: "wkqmfat0", defaultMessage: "Drop to add to media" })}</span>
        </div>
      ) : null}
    </div>
  );
}
