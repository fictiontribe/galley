import type { BlockType } from "@galley/core/types";
import { useIntl } from "react-intl";
import { PaletteList } from "@/features/builder/PaletteList";
import { Button, Dialog } from "@/ui";
import { useForm } from "../form/context";

export interface SectionPaletteProps {
  open: boolean;
  onClose: () => void;
  blocks: readonly BlockType[];
  /** Where the section will go: the only one on the page, at its end, at its top, or after the section labelled `label`. */
  position: SectionPosition;
  onPick: (block: BlockType) => void;
}

export type SectionPosition = { at: "only" } | { at: "end" } | { at: "top" } | { at: "after"; label: string };

/** "Add section": the site's section types — the same palette the Arrange panel shows beside the page. */
export function SectionPalette({ open, onClose, blocks, position, onPick }: SectionPaletteProps) {
  const intl = useIntl();
  const { siteId } = useForm();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: Title of the dialog that lists the site's section types to add to a page.
      title={intl.formatMessage({ id: "axggihia", defaultMessage: "Add a section" })}
      description={intl.formatMessage(
        /* i18n: Under “Add a section”. {at} is where the new section goes: only (the page has no sections yet), end, top, or other
           (after the section named {label}, a section type from the site's config, such as “Hero”). */
        {
          id: "vbxrbh7p",
          defaultMessage:
            "It goes {at, select, only {on this page} end {at the end of the page} top {at the top of the page} other {after “{label}”}}. Its layout comes from one already on the site; the words start empty.",
        },
        { at: position.at, label: position.at === "after" ? position.label : "" },
      )}
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          {/* i18n: Button that closes the Add a section dialog without adding one. Short. */ intl.formatMessage({ id: "ojrr0k8p", defaultMessage: "Keep editing" })}
        </Button>
      }
    >
      {open ? <PaletteList siteId={siteId} blocks={blocks} layout="grid" onPick={onPick} autoFocus /> : null}
    </Dialog>
  );
}
