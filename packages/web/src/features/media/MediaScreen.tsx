import { useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useParams } from "react-router-dom";
import { PRODUCT } from "@galley/core/brand";
import type { MediaItem } from "@galley/core/types";
import "@/styles/media.css";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { commaList } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { invalidate, useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Button, Checkbox, ConfirmDialog, Dialog, Icon, PageHeader, SegmentedControl } from "@/ui";
import { useMay } from "@/lib/may";
import { ConnectBucketDialog } from "./storage/ConnectBucketDialog";
import { MoveStatus } from "./storage/MoveStatus";
import { deleteStored, isStored, useMediaStorage } from "./storage/useMediaStorage";
import { GeneratePanel } from "./GeneratePanel";
import { MediaDetails } from "./MediaDetails";
import { MediaLibraryPane } from "./MediaLibraryPane";
import type { MediaKind } from "./mediaPaths";
import { GenerateVideoPanel } from "./video/GenerateVideoPanel";
import { VideoJobs } from "./video/VideoJobs";

const KINDS: ReadonlyArray<{ value: MediaKind; label: Descriptor }> = [
  { value: "all", label: /* i18n: Option of the Show switch on the Media screen: every kind of file. Short. */ message({ id: "wdmu7i41", defaultMessage: "All" }) },
  { value: "image", label: /* i18n: Option of the Show switch on the Media screen: images only. Short. */ message({ id: "f828gv8v", defaultMessage: "Images" }) },
  { value: "video", label: /* i18n: Option of the Show switch on the Media screen: videos only. Short. */ message({ id: "cy4l8hz9", defaultMessage: "Videos" }) },
  { value: "document", label: /* i18n: Option of the Show switch on the Media screen: documents such as PDFs only. Short. */ message({ id: "zqoqtx3p", defaultMessage: "Documents" }) },
];

/** /sites/:siteId/media — every image on the site: search, upload, generate, details, delete. */
export function MediaScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of the Media screen, the site's images and files. */ intl.formatMessage({ id: "suw5pfn8", defaultMessage: "Media" }) }] });
  const media = useQuery(keys.media(siteId), () => api("GET /api/sites/:siteId/media", { params: { siteId } }));
  const [kind, setKind] = useState<MediaKind>("all");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [makingVideo, setMakingVideo] = useState(false);
  const [deleting, setDeleting] = useState<MediaItem | null>(null);
  const selected = media.data?.items.find((item) => item.path === selectedPath) ?? null;
  const storage = useMediaStorage(siteId);
  const may = useMay();
  const mayPublish = may("POST /api/sites/:siteId/publish");
  const [storageOpen, setStorageOpen] = useState(false);
  const [unusedOnly, setUnusedOnly] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const bucket = storage.data?.bucket.connected ? storage.data.bucket : null;
  const images = storage.data?.images.connected ? storage.data.images : null;

  /** Deleting from the bucket is for good, so it always asks; a file a page uses is refused, with where. */
  const removeStored = async (item: MediaItem) => {
    const result = await deleteStored(siteId, [item.path]);
    const refused = result.refused[0];
    if (refused) {
      const pages = [...refused.working, ...refused.published.filter((path) => !refused.working.includes(path))];
      notify({
        tone: "warning",
        // i18n: Toast title when a file in the bucket can't be deleted because a page uses it. {name} is the file's name.
        title: intl.formatMessage({ id: "jtl9lu98", defaultMessage: "{name} wasn’t deleted" }, { name: item.name }),
        body: intl.formatMessage(
          // i18n: Toast body under “{name} wasn’t deleted”. {pages} is a comma list of the paths of the pages that use the file; {count} is how many.
          { id: "d3cnqnm2", defaultMessage: "{count, plural, =1 {A page still uses it: {pages}. Take it out of that page and publish first.} other {# pages still use it: {pages}. Take it out of those pages and publish first.}}" },
          { pages: commaList(pages), count: pages.length },
        ),
      });
      return;
    }
    setSelectedPath((current) => (current === item.path ? null : current));
    notify({ tone: "neutral", title: /* i18n: Toast title after a file was deleted from the site's storage bucket for good. {name} is the file's name. */ intl.formatMessage({ id: "h5bvmqy2", defaultMessage: "{name} deleted from the bucket" }, { name: item.name }) });
  };

  /**
   * Delete, then offer Undo — which discards the deletion, exactly as Proof
   * would, so it works until the deletion is published. A file that was never
   * published can't come back, so that one asks first instead.
   */
  const remove = async (item: MediaItem) => {
    await api("DELETE /api/sites/:siteId/media", { params: { siteId }, query: { path: item.path } });
    invalidate(keys.media(siteId));
    setSelectedPath((current) => (current === item.path ? null : current));
    if (item.status === "added") {
      notify({ tone: "neutral", title: /* i18n: Toast title after a file was deleted from media. {name} is the file's name. */ intl.formatMessage({ id: "b64wcfyo", defaultMessage: "{name} deleted" }, { name: item.name }) });
      return;
    }
    const publisher = mayPublish ? "you" : "other";
    notify({
      tone: "neutral",
      // i18n: Toast title after a file was deleted from media. {name} is the file's name.
      title: intl.formatMessage({ id: "v4o6rfsi", defaultMessage: "{name} deleted" }, { name: item.name }),
      body:
        item.status === "modified"
          ? /* i18n: Toast body after deleting a file that had unpublished changes. {publisher} is you for someone who may publish, other for a Contributor; editor and owner are roles. Undo is the toast's button. */ intl.formatMessage(
              { id: "imf7fgu0", defaultMessage: "It leaves the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. Until then, Undo brings back the published version." },
              { publisher },
            )
          : /* i18n: Toast body after deleting a published file. {publisher} is you for someone who may publish, other for a Contributor; editor and owner are roles. Undo is the toast's button. */ intl.formatMessage(
              { id: "le34ehik", defaultMessage: "It leaves the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. Until then, Undo brings it back." },
              { publisher },
            ),
      action: {
        // i18n: Button in the toast after a file was deleted from media; brings it back. Short.
        label: intl.formatMessage({ id: "rffsgf2h", defaultMessage: "Undo" }),
        onClick: () =>
          void useChanges
            .getState()
            .discard([item.path])
            .then(() => {
              invalidate(keys.media(siteId));
              setSelectedPath(item.path);
              notify({ tone: "neutral", title: /* i18n: Toast title after Undo brought back a deleted file. {name} is the file's name. */ intl.formatMessage({ id: "x4uvgu1v", defaultMessage: "{name} is back" }, { name: item.name }) });
            })
            .catch((error: unknown) => notify({ tone: "danger", title: /* i18n: Toast title when Undo couldn't bring back a deleted file. */ intl.formatMessage({ id: "mtg53isu", defaultMessage: "Couldn’t bring it back" }), body: errorShape(error).message })),
      },
    });
  };
  // Published files go at once (Undo brings them back); files with unpublished work ask first.
  const requestDelete = (item: MediaItem) => {
    if (isStored(item)) setDeleting(item);
    else if (item.status === "clean") {
      void remove(item).catch((error: unknown) =>
        notify({ tone: "danger", title: /* i18n: Toast title when a file couldn't be deleted from media. */ intl.formatMessage({ id: "rcs5gsiv", defaultMessage: "Couldn’t delete the file" }), body: errorShape(error).message, detail: errorShape(error).detail }),
      );
    } else setDeleting(item);
  };

  return (
    <div className="app-screen app-media">
      <div className="app-screen__inner app-screen__inner--fill">
        <PageHeader
          // i18n: Heading of the Media screen.
          title={intl.formatMessage({ id: "xw2n57h2", defaultMessage: "Media" })}
          // i18n: Under the Media screen's heading.
          description={intl.formatMessage({ id: "toyk7q32", defaultMessage: "Images and files the site uses. Drop files anywhere here, or paste an image." })}
          actions={
            <>
              <Button variant="secondary" icon="upload" onClick={() => fileInput.current?.click()}>
                {/* i18n: Button at the top of the Media screen that opens the file chooser. Short. */ intl.formatMessage({ id: "v0rwlhg4", defaultMessage: "Upload" })}
              </Button>
              <Button variant="quiet" icon="plus" onClick={() => setGenerating(true)}>
                {/* i18n: Button at the top of the Media screen that opens the image generator. */ intl.formatMessage({ id: "qswf1sr2", defaultMessage: "Generate an image" })}
              </Button>
              <Button variant="quiet" icon="play" onClick={() => setMakingVideo(true)}>
                {/* i18n: Button at the top of the Media screen that opens the video generator. */ intl.formatMessage({ id: "yzqylo14", defaultMessage: "Generate a video" })}
              </Button>
            </>
          }
        />
        <div className="app-card app-card--pad media-storage-strip">
          <Icon name="globe" />
          <p>
            {images
              ? bucket?.config
                ? intl.formatMessage(
                    /* i18n: Strip at the top of the Media screen when Cloudflare Images (a product name) and a storage bucket are both connected.
                       {named} is yes when {store} holds the bucket's service (such as Cloudflare R2); {bucket} is the bucket's name. */
                    { id: "vj8ls73x", defaultMessage: "New pictures go to Cloudflare Images, resized and sent as WebP or AVIF; other files go to {named, select, yes {{store}} other {the bucket}} ({bucket})." },
                    { named: bucket.store?.product ? "yes" : "other", store: bucket.store?.product ?? "", bucket: bucket.config.bucket },
                  )
                : /* i18n: Strip at the top of the Media screen when Cloudflare Images (a product name) is connected and no bucket. */ intl.formatMessage({ id: "n0hpz8pe", defaultMessage: "New pictures go to Cloudflare Images, resized and sent as WebP or AVIF; other files are kept with the site’s pages." })
              : bucket?.config
                ? intl.formatMessage(
                    /* i18n: Strip at the top of the Media screen when a storage bucket is connected. {named} is yes when {store} holds
                       the bucket's service (such as Cloudflare R2); {bucket} is the bucket's name; {host} is the address files load from. */
                    { id: "kfi56c7m", defaultMessage: "New files go to {named, select, yes {{store}} other {the bucket}} ({bucket}) and are loaded from {host}." },
                    { named: bucket.store?.product ? "yes" : "other", store: bucket.store?.product ?? "", bucket: bucket.config.bucket, host: bucket.config.publicUrl.replace(/^https?:\/\//, "") },
                  )
                : /* i18n: Strip at the top of the Media screen when no storage is connected: files go in the site's repository. */ intl.formatMessage({ id: "hm15ik1c", defaultMessage: "New files are kept with the site’s pages." })}
            {bucket?.trialAddress
              ? ` ${/* i18n: Added to the strip at the top of the Media screen while the bucket uses its r2.dev address (a Cloudflare trial address; keep r2.dev as it is). */ intl.formatMessage({ id: "n4m6hptl", defaultMessage: "The r2.dev address is for trying out: connect a custom domain before the site goes live." })}`
              : ""}
          </p>
          {may("PUT /api/sites/:siteId/media/storage") ? (
            <Button size="sm" variant="secondary" onClick={() => setStorageOpen(true)}>
              {/* i18n: Button in the strip at the top of the Media screen that opens where new media goes. */ intl.formatMessage({ id: "mffoamdo", defaultMessage: "Storage settings" })}
            </Button>
          ) : null}
        </div>
        <MoveStatus key={siteId} siteId={siteId} status={storage.data} />
        <VideoJobs
          siteId={siteId}
          onSaved={(item) => {
            setSelectedPath(item.path);
            notify({
              tone: "success",
              // i18n: Toast title after a generated video was saved into media.
              title: intl.formatMessage({ id: "qhq6tspg", defaultMessage: "Video saved" }),
              // i18n: Toast body after a generated file was saved into media. {name} is its file name.
              body: intl.formatMessage({ id: "bom3eo79", defaultMessage: "“{name}” is in media, ready to use." }, { name: item.name }),
            });
          }}
        />
        <div className="app-media__layout">
          <MediaLibraryPane
            siteId={siteId}
            kind={kind}
            selected={selectedPath}
            onSelect={(item) => setSelectedPath(item?.path ?? null)}
            onGenerate={() => setGenerating(true)}
            unusedOnly={unusedOnly}
            fileInput={fileInput}
            toolbar={
              <>
                <SegmentedControl
                  // i18n: Screen reader name of the switch that filters the Media screen by kind of file (All, Images, Videos, Documents).
                  label={intl.formatMessage({ id: "hajjhua4", defaultMessage: "Show" })}
                  options={KINDS.map(({ value, label }) => ({ value, label: intl.formatMessage(label) }))}
                  value={kind}
                  onChange={setKind}
                />
                {bucket || images ? (
                  <Checkbox
                    // i18n: Checkbox on the Media screen that shows only the stored files no page uses.
                    label={intl.formatMessage({ id: "nkhg700c", defaultMessage: "Not used on any page" })}
                    checked={unusedOnly}
                    onChange={setUnusedOnly}
                  />
                ) : null}
              </>
            }
          />
          {selected ? <MediaDetails siteId={siteId} item={selected} onDelete={requestDelete} /> : null}
        </div>
      </div>
      <Dialog open={generating} onClose={() => setGenerating(false)} title={/* i18n: Title of the image generator dialog on the Media screen. */ intl.formatMessage({ id: "lces2rpy", defaultMessage: "Generate an image" })} size="xl">
        {generating ? (
          <GeneratePanel
            siteId={siteId}
            onSaved={(item) => {
              setGenerating(false);
              setSelectedPath(item.path);
              notify({
                tone: "success",
                // i18n: Toast title after a generated image was saved into media.
                title: intl.formatMessage({ id: "kysh41d3", defaultMessage: "Image saved" }),
                // i18n: Toast body after a generated file was saved into media. {name} is its file name.
                body: intl.formatMessage({ id: "m9xccyey", defaultMessage: "“{name}” is in media, ready to use." }, { name: item.name }),
              });
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={makingVideo} onClose={() => setMakingVideo(false)} title={/* i18n: Title of the video generator dialog on the Media screen. */ intl.formatMessage({ id: "hvxl9py4", defaultMessage: "Generate a video" })} size="lg">
        {makingVideo ? (
          <GenerateVideoPanel
            siteId={siteId}
            onCancel={() => setMakingVideo(false)}
            onStarted={() => {
              setMakingVideo(false);
              notify({
                tone: "neutral",
                // i18n: Toast title once a video has started being made.
                title: intl.formatMessage({ id: "bsyh4wtm", defaultMessage: "Making the video" }),
                // i18n: Toast body under “Making the video”. Media is the Media screen.
                body: intl.formatMessage({ id: "ynts7els", defaultMessage: "It takes a few minutes. It waits at the top of Media when it’s ready — you can leave this screen." }),
              });
            }}
          />
        ) : null}
      </Dialog>
      <ConnectBucketDialog siteId={siteId} open={storageOpen} onClose={() => setStorageOpen(false)} />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={
          isStored(deleting)
            ? /* i18n: Title of the dialog before deleting a file from the site's storage bucket for good. {name} is the file's name. */ intl.formatMessage({ id: "h1u2ppyk", defaultMessage: "Delete “{name}” from the bucket?" }, { name: deleting?.name ?? "" })
            : /* i18n: Title of the dialog before deleting a file from media. {name} is the file's name. */ intl.formatMessage({ id: "w5fts9l7", defaultMessage: "Delete “{name}”?" }, { name: deleting?.name ?? "" })
        }
        body={
          isStored(deleting)
            ? /* i18n: In the dialog before deleting a file from the bucket. Proof is the screen of changes waiting to be published. {product} is the app's name, Galley. */ intl.formatMessage({ id: "p0b7euic", defaultMessage: "It is removed from the bucket for good: nothing can bring it back, and Proof can’t discard it. {product} checks first that no page uses it, published or not." }, { product: PRODUCT.name })
            : deleting?.status === "added"
              ? /* i18n: In the dialog before deleting a file that was never published. */ intl.formatMessage({ id: "dnz4a7cj", defaultMessage: "It hasn’t been published, so once it’s deleted it can’t be brought back. Pages that use it will show a missing image." })
              : /* i18n: In the dialog before deleting a published file that has unpublished changes. Undo is the button in the toast that follows. */ intl.formatMessage({ id: "mbj95uzq", defaultMessage: "Its unpublished changes are lost; Undo brings back only the published version. Pages that use it will show a missing image once this is published." })
        }
        // i18n: Confirm button of the dialog before deleting a file from media.
        confirmLabel={intl.formatMessage({ id: "ztegvcir", defaultMessage: "Delete file" })}
        // i18n: The confirm button while a file is being deleted. Short.
        busyLabel={intl.formatMessage({ id: "v6x7bbp8", defaultMessage: "Deleting" })}
        // i18n: Cancel button of the dialog before deleting a file from media. Short.
        cancelLabel={intl.formatMessage({ id: "brn4jt33", defaultMessage: "Keep it" })}
        // i18n: Error title in the dialog when a file couldn't be deleted from media.
        errorTitle={intl.formatMessage({ id: "th1tcl05", defaultMessage: "Couldn’t delete the file" })}
        onConfirm={() => (deleting ? (isStored(deleting) ? removeStored(deleting) : remove(deleting)) : undefined)}
      />
    </div>
  );
}
