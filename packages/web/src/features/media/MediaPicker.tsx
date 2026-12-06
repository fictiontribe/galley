import { useEffect, useState } from "react";
import type { MediaItem } from "@galley/core/types";
import "@/styles/media.css";
import { api } from "@/lib/api";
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
  /** The field's current value. Its image starts out chosen. */
  current?: string;
  onClose: () => void;
  /** Called with the chosen image's site URL, e.g. "/images/team/ana.webp". */
  onPick: (url: string) => void;
}

const TABS = [
  { id: "library", label: "From media" },
  { id: "generate", label: "Generate" },
];

/** Choose an image for a field: from media (search, upload, drop, paste) or generate one. */
export function MediaPicker({ siteId, open, current, onClose, onPick }: MediaPickerProps) {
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
      title="Choose an image"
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
            Keep editing
          </Button>
          {tab === "library" ? (
            <Button variant="primary" disabled={!selected} onClick={() => use(selected)}>
              Use image
            </Button>
          ) : null}
        </>
      }
    >
      <Tabs label="Where the image comes from" idBase="picker" items={TABS} value={tab} onChange={setTab} />
      <TabPanel idBase="picker" id="library" value={tab}>
        <MediaLibraryPane siteId={siteId} kind="image" selected={selected?.path ?? null} onSelect={setChosen} onActivate={use} onGenerate={() => setTab("generate")} className="app-picker__library" />
      </TabPanel>
      <TabPanel idBase="picker" id="generate" value={tab}>
        {tab === "generate" ? <GeneratePanel siteId={siteId} onSaved={(item) => use(item)} /> : null}
      </TabPanel>
    </Dialog>
  );
}
