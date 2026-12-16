import { useState } from "react";
import { useIntl } from "react-intl";
import { isOfficeFile } from "@galley/core/office-files";
import type { MediaItem } from "@galley/core/types";
import { rawFileUrl } from "@/lib/api";
import { bytes, relativeTime } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { Badge, Button, Icon, IconButton, Input } from "@/ui";
import { documentType, folderOf, kindOf } from "./mediaPaths";
import { isStored, useMediaStorage, useUsage } from "./storage/useMediaStorage";

export interface MediaDetailsProps {
  siteId: string;
  item: MediaItem;
  onDelete: (item: MediaItem) => void;
}

const STATUS: Record<MediaItem["status"], Descriptor> = {
  // i18n: Status of a file in the site's repository, in the media details beside Status.
  clean: message({ id: "htx09yjl", defaultMessage: "Published" }),
  // i18n: Status of a file in the site's repository, in the media details beside Status: added since the last publish.
  added: message({ id: "a1jfynt4", defaultMessage: "New — not published yet" }),
  // i18n: Status of a file in the site's repository, in the media details beside Status: changed since the last publish.
  modified: message({ id: "qw5ykxbg", defaultMessage: "Changed — not published yet" }),
  // i18n: Status of a file in the site's repository, in the media details beside Status: deleted, not yet published.
  deleted: message({ id: "rxxxz3ye", defaultMessage: "Deleted" }),
};

/** Where a file kept in the bucket or Cloudflare Images is used: pages of the working copy, files of the published version. */
function UsedOn({ siteId, item }: { siteId: string; item: MediaItem }) {
  const intl = useIntl();
  const usage = useUsage(siteId, item);
  if (!usage.data) return <p className="g-hint">{/* i18n: Under Used on in the media details while the pages that use a stored file are looked up. */ intl.formatMessage({ id: "lmv8bm8m", defaultMessage: "Looking for pages that use it…" })}</p>;
  const { working, published } = usage.data;
  const onlyPublished = published.filter((path) => !working.some((page) => page.path === path));
  if (!working.length && !onlyPublished.length) return <p className="g-hint">{/* i18n: Under Used on in the media details, for a file kept in the bucket or Cloudflare Images that no page uses. */ intl.formatMessage({ id: "z6kw5960", defaultMessage: "No page uses it yet. It is public at its address all the same." })}</p>;
  return (
    <ul className="media-storage__used">
      {working.map((page) => (
        <li key={page.path}>
          <span>{page.title}</span> <span className="g-mono g-hint">{page.path}</span>
        </li>
      ))}
      {onlyPublished.map((path) => (
        <li key={path}>
          <span className="g-mono">{path}</span> <span className="g-hint">{/* i18n: After a page's path under Used on in the media details, when only the published version of that page uses the file. */ intl.formatMessage({ id: "pz5u0q6p", defaultMessage: "— the published version" })}</span>
        </li>
      ))}
    </ul>
  );
}

/** The selected file: a large preview, its address with Copy, size, where it lives, and Delete. */
export function MediaDetails({ siteId, item, onDelete }: MediaDetailsProps) {
  const intl = useIntl();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(item.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const stored = isStored(item);
  // The app shows a stored file through the server only up to 25 MB; a larger one opens at its own address.
  const tooLarge = stored && item.size > 25 * 1024 * 1024;
  const isImage = kindOf(item) === "image" && !tooLarge;
  return (
    <aside className="app-media-details" aria-label={/* i18n: Screen reader name of the media details panel. {name} is the file's name. */ intl.formatMessage({ id: "yx699fcl", defaultMessage: "Details of {name}" }, { name: item.name })}>
      <div className="app-media-details__preview">
        {isImage ? (
          <img src={rawFileUrl(siteId, item.path)} alt="" />
        ) : tooLarge ? (
          <p className="g-hint">{/* i18n: In the media details in place of the preview, for a stored file over 25 MB. */ intl.formatMessage({ id: "zmxehsvz", defaultMessage: "Larger than 25 MB, so it isn’t shown here. Open it at its address." })}</p>
        ) : kindOf(item) === "video" ? (
          <video src={rawFileUrl(siteId, item.path)} controls preload="metadata" playsInline aria-label={item.name} />
        ) : (
          <Icon name="page" size={28} />
        )}
      </div>
      <div>
        <h2 className="app-media-details__name">{item.name}</h2>
        {item.status !== "clean" ? <Badge tone={item.status === "added" ? "insert" : item.status === "deleted" ? "delete" : "change"}>{item.status === "added"
              ? /* i18n: Badge in the media details on a file added since the last publish. Short. */ intl.formatMessage({ id: "xg904wqz", defaultMessage: "New" })
              : item.status === "deleted"
                ? /* i18n: Badge in the media details on a file deleted since the last publish. Short. */ intl.formatMessage({ id: "dosqb8d5", defaultMessage: "Deleted" })
                : /* i18n: Badge in the media details on a file changed since the last publish. Short. */ intl.formatMessage({ id: "o8n0ui1p", defaultMessage: "Edited" })}</Badge> : null}
      </div>
      <div className="app-media-details__url">
        <Input size="sm" mono readOnly value={item.url} aria-label={/* i18n: Screen reader name of the read-only box with a file's address, in the media details. */ intl.formatMessage({ id: "mkt6o5yv", defaultMessage: "Address on the site" })} onFocus={(event) => event.target.select()} />
        <IconButton icon={copied ? "check" : "copy"} label={copied ? /* i18n: Tooltip of the copy button in the media details, just after a click. Short. */ intl.formatMessage({ id: "kydhbgy8", defaultMessage: "Copied" }) : /* i18n: Tooltip of the button that copies a file's address, in the media details. */ intl.formatMessage({ id: "am7p90bt", defaultMessage: "Copy address" })} onClick={() => void copy()} />
      </div>
      <dl className="app-media-details__facts">
        {item.width && item.height ? (
          <>
            <dt>{/* i18n: Label in the media details: a picture's width and height. Short. */ intl.formatMessage({ id: "ocynnorn", defaultMessage: "Size" })}</dt>
            <dd>{/* i18n: A picture's width and height in pixels, in the media details. */ intl.formatMessage({ id: "f5szp4q1", defaultMessage: "{width} × {height} px" }, { width: String(item.width), height: String(item.height) })}</dd>
          </>
        ) : null}
        <dt>{/* i18n: Label in the media details: a file's size and type. Short. */ intl.formatMessage({ id: "bcbpw1en", defaultMessage: "File" })}</dt>
        <dd>
          {bytes(item.size)} · {kindOf(item) === "document" ? documentType(item) : item.type.replace(/^image\//, "").replace("+xml", "").toUpperCase()}
        </dd>
        {stored ? (
          <>
            <dt>{/* i18n: Label in the media details: where a file outside the repository is kept. Short. */ intl.formatMessage({ id: "r705kxga", defaultMessage: "Kept in" })}</dt>
            <dd>
              <StoredIn item={item} siteId={siteId} />
            </dd>
            <dt>{/* i18n: Label in the media details: whether a file is published. Short. */ intl.formatMessage({ id: "lhbdio35", defaultMessage: "Status" })}</dt>
            <dd>
              {item.status === "added"
                ? /* i18n: Status of a file kept in the bucket or Cloudflare Images, in the media details, before any published page uses it. */ intl.formatMessage({ id: "i7iv6lkt", defaultMessage: "Uploaded — no published page uses it yet" })
                : /* i18n: Status of a file kept in the bucket or Cloudflare Images, in the media details. */ intl.formatMessage({ id: "arevfnbz", defaultMessage: "Uploaded" })}
            </dd>
          </>
        ) : (
          <>
            <dt>{/* i18n: Label in the media details: the folder of the site's repository a file is in. Short. */ intl.formatMessage({ id: "tk6ps2ua", defaultMessage: "Folder" })}</dt>
            <dd className="g-mono">{folderOf(item.path)}</dd>
            <dt>{/* i18n: Label in the media details: whether a file is published. Short. */ intl.formatMessage({ id: "rl875kg2", defaultMessage: "Status" })}</dt>
            <dd>{intl.formatMessage(STATUS[item.status])}</dd>
          </>
        )}
        <dt>{/* i18n: Label in the media details: when a file last changed; the time follows on its own. Short. */ intl.formatMessage({ id: "c8g191nx", defaultMessage: "Changed" })}</dt>
        <dd>{relativeTime(item.modifiedAt)}</dd>
      </dl>
      {stored ? (
        <section className="media-storage__used-on" aria-label={/* i18n: Screen reader name of the list of pages that use a stored file, in the media details. */ intl.formatMessage({ id: "canfnyxh", defaultMessage: "Used on" })}>
          <h3 className="g-eyebrow">{/* i18n: Small heading over the pages that use a stored file, in the media details. */ intl.formatMessage({ id: "x8ekvvup", defaultMessage: "Used on" })}</h3>
          <UsedOn siteId={siteId} item={item} />
        </section>
      ) : null}
      <div className="app-media-details__actions">
        <a className="g-btn g-btn--secondary g-btn--sm" href={stored ? item.url : rawFileUrl(siteId, item.path)} target="_blank" rel="noreferrer noopener">
          <Icon name="external" />
          {isOfficeFile(item.name)
            ? /* i18n: Link in the media details of a Word, Excel or PowerPoint file, which the browser saves rather than shows. Short. */ intl.formatMessage({ id: "a786xfr9", defaultMessage: "Download" })
            : /* i18n: Link in the media details that opens the file in a new tab. */ intl.formatMessage({ id: "dj9mflab", defaultMessage: "Open full size" })}
        </a>
        <Button size="sm" variant="danger-quiet" icon="trash" onClick={() => onDelete(item)}>
          {stored
            ? /* i18n: Button in the media details for a file in the bucket or Cloudflare Images; nothing can bring it back. */ intl.formatMessage({ id: "k82ws5om", defaultMessage: "Delete for good" })
            : /* i18n: Button in the media details that deletes a file from the site. Short. */ intl.formatMessage({ id: "b1x51yn2", defaultMessage: "Delete" })}
        </Button>
      </div>
    </aside>
  );
}

function StoredIn({ siteId, item }: { siteId: string; item: MediaItem }) {
  const intl = useIntl();
  const status = useMediaStorage(siteId);
  const store = status.data?.bucket.store?.product;
  const place = item.location === "bucket" && store ? "named" : (item.location ?? "other");
  return (
    <>
      {intl.formatMessage(
        /* i18n: In the media details beside Kept in. {place}: images is Cloudflare Images (a product name), bucket the
           site's storage bucket, named the bucket with its service's name ({store}, such as Cloudflare R2), other the site's repository. */
        { id: "zc3rdcjt", defaultMessage: "{place, select, images {Cloudflare Images} bucket {The bucket} named {The bucket ({store})} other {The site}}" },
        { place, store: store ?? "" },
      )}
    </>
  );
}
