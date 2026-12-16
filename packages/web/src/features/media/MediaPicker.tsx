import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import type { MediaItem } from "@galley/core/types";
import "@/styles/media.css";
import { api } from "@/lib/api";
import { message } from "@/lib/intl";
import { useQuery } from "@/lib/query";
import { useSite } from "@/lib/stores/site";
import { keys } from "@/lib/sync";
import { Button, Dialog, TabPanel, Tabs } from "@/ui";
import { GeneratePanel } from "./GeneratePanel";
import { MediaLibraryPane } from "./MediaLibraryPane";
import { itemForValue, valueNames } from "./mediaPaths";

export interface MediaPickerProps {
  siteId: string;
  open: boolean;
  /** image: pictures only, with Generate. all: any file in media, for a field that holds a link. */
  kind?: "image" | "all";
  /** The field's current value. Its file starts out chosen. */
  current?: string;
  onClose: () => void;
  /** Called with the chosen file's site URL, e.g. "/images/team/ana.webp". */
  onPick: (url: string) => void;
}

const TABS = [
  { id: "library", label: /* i18n: Tab of the image picker: choose an image already in media. Short. */ message({ id: "m8a428rm", defaultMessage: "From media" }) },
  { id: "generate", label: /* i18n: Tab of the image picker: make a new image from a description. Short. */ message({ id: "kzt5ush5", defaultMessage: "Generate" }) },
];

/** Choose a file for a field from media (search, upload, drop, paste); an image can also be generated. */
export function MediaPicker({ siteId, open, kind = "image", current, onClose, onPick }: MediaPickerProps) {
  const intl = useIntl();
  const images = kind === "image";
  const [tab, setTab] = useState("library");
  const [chosen, setChosen] = useState<MediaItem | null>(null);
  const library = useQuery(keys.media(siteId), () => api("GET /api/sites/:siteId/media", { params: { siteId } }), { enabled: open });
  const media = useSite((s) => s.detail?.model.media ?? null);
  const selected = chosen ?? itemForValue(library.data?.items ?? [], current, media);

  useEffect(() => {
    if (open) setChosen(null);
  }, [open]);

  const use = (item: MediaItem | null) => {
    if (!item) return;
    // The image the field already has, however its value spells it: nothing to write, so nothing waits in Proof.
    if (!valueNames(current, item, media)) onPick(item.url);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        images
          ? /* i18n: Title of the image picker, opened from an image field. */ intl.formatMessage({ id: "iytfvdpt", defaultMessage: "Choose an image" })
          : /* i18n: Title of the file picker, opened from a link field: any file in media. */ intl.formatMessage({ id: "twy6pppr", defaultMessage: "Choose a file" })
      }
      size="xl"
      className="app-picker"
      footer={
        <>
          {selected && tab === "library" ? (
            <span className="app-dialog__hint g-mono" title={selected.path}>
              {selected.url}
            </span>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Button of the image picker that closes it without changing the field. */ intl.formatMessage({ id: "hi8pmpp1", defaultMessage: "Keep editing" })}
          </Button>
          {tab === "library" ? (
            <Button variant="primary" disabled={!selected} onClick={() => use(selected)}>
              {images
                ? /* i18n: Button of the image picker that puts the chosen image in the field. Short. */ intl.formatMessage({ id: "hgb7bvkq", defaultMessage: "Use image" })
                : /* i18n: Button of the file picker that puts the chosen file's address in the link field. Short. */ intl.formatMessage({ id: "cd4i2zb7", defaultMessage: "Use file" })}
            </Button>
          ) : null}
        </>
      }
    >
      {images ? (
        <>
          <Tabs
            // i18n: Screen reader name of the image picker's tabs (From media, Generate).
            label={intl.formatMessage({ id: "cy25usqt", defaultMessage: "Where the image comes from" })}
            idBase="picker"
            items={TABS.map(({ id, label }) => ({ id, label: intl.formatMessage(label) }))}
            value={tab}
            onChange={setTab}
          />
          <TabPanel idBase="picker" id="library" value={tab}>
            <MediaLibraryPane siteId={siteId} kind="image" selected={selected?.path ?? null} onSelect={setChosen} onActivate={use} onGenerate={() => setTab("generate")} className="app-picker__library" />
          </TabPanel>
          <TabPanel idBase="picker" id="generate" value={tab}>
            {tab === "generate" ? <GeneratePanel siteId={siteId} onSaved={(item) => use(item)} /> : null}
          </TabPanel>
        </>
      ) : (
        <MediaLibraryPane siteId={siteId} kind="all" selected={selected?.path ?? null} onSelect={setChosen} onActivate={use} className="app-picker__library" />
      )}
    </Dialog>
  );
}
