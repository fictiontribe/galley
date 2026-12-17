import { useCallback, useMemo, useRef, useState } from "react";
import { SECTION_KEY, SECTION_VARIANTS } from "@galley/core/sections";
import type { BlockType, Field, FieldPath, JsonValue } from "@galley/core/types";
import { useIntl } from "react-intl";
import { Button, EditMark } from "@/ui";
import { useEditCount, useForm, useFormValue } from "../form/context";
import { addSection } from "../form/addSection";
import { blockLabel, blockTypeOf, itemSummary } from "../form/summary";
import { type FieldProps } from "./common";
import { FieldList } from "./FieldList";
import { RequiredMark } from "./FieldShell";
import { ItemCards } from "./items/ItemCards";
import { SectionPalette, type SectionPosition } from "./SectionPalette";

const NO_FIELDS: Field[] = [];
const NO_BLOCKS: BlockType[] = [];

/** `blocks`: the page's sections — fold, reorder, duplicate, remove, and add from the site's own section types. */
export function BlocksField({ field, path, showKey }: FieldProps) {
  const intl = useIntl();
  const { store, entryPath } = useForm();
  const value = useFormValue(path);
  const items = Array.isArray(value) ? value : [];
  const edits = useEditCount(path);
  const discriminator = field.discriminator ?? "type";
  const skip = useMemo(() => [discriminator, SECTION_KEY, SECTION_VARIANTS], [discriminator]);
  const blocks = field.blocks ?? NO_BLOCKS;
  const [palette, setPalette] = useState<number | null>(null);
  const [added, setAdded] = useState<{ index: number; token: number } | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;

  const describe = useCallback(
    (item: JsonValue | undefined, index: number) => {
      const block = blockTypeOf(item, field);
      const type = block?.type ?? "";
      return { label: blockLabel(item, field), summary: itemSummary(item, block?.fields), key: `${field.key}[${index}]${type ? ` · ${type}` : ""}` };
    },
    [field],
  );

  const renderBody = useCallback(
    (itemPath: FieldPath, item: JsonValue | undefined) => {
      const block = blockTypeOf(item, field);
      return (
        <>
          {block ? null : <p className="g-hint">{/* i18n: Inside a section whose type the site's config doesn't describe. */ intl.formatMessage({ id: "jlad24m1", defaultMessage: "This section type isn’t described by the site, so its fields get plain controls." })}</p>}
          <FieldList fields={block?.fields ?? NO_FIELDS} basePath={itemPath} skip={skip} />
        </>
      );
    },
    [field, skip, intl],
  );

  const positionOf = (index: number): SectionPosition => {
    if (index >= items.length) return items.length === 0 ? { at: "only" } : { at: "end" };
    if (index === 0) return { at: "top" };
    return { at: "after", label: blockLabel(items[index - 1], field) };
  };

  const add = (block: BlockType) => {
    const index = palette ?? items.length;
    // The same insert the Arrange panel makes on the page.
    addSection({ store, field, path: pathRef.current, block, index, entryPath });
    setPalette(null);
    setAdded({ index, token: Date.now() });
  };

  return (
    <section className="app-list app-sections" data-path={path.join(".")}>
      <div className="app-list__head">
        <span className="g-label">
          {field.label}
          {field.required ? <RequiredMark /> : null}
        </span>
        {showKey ? <span className="g-field__key">{field.key}</span> : null}
        <span className="g-hint">{/* i18n: Beside a page's Sections heading in the form: how many sections it has. */ intl.formatMessage({ id: "db4gu5aw", defaultMessage: "{count, plural, one {# section} other {# sections}}" }, { count: items.length })}</span>
        {edits > 0 ? (
          <EditMark>{/* i18n: Badge beside a page's sections in the form: how many of their fields were edited since the last publish. Short. */ intl.formatMessage({ id: "i1v0qjqd", defaultMessage: "{count, plural, =1 {Edited} other {# edits}}" }, { count: edits })}</EditMark>
        ) : null}
      </div>
      {items.length === 0 ? <p className="app-sections__empty">{/* i18n: In the form, for a page with no sections yet. */ intl.formatMessage({ id: "eyi356xe", defaultMessage: "No sections yet. Add the first one from the types this site already uses." })}</p> : null}
      <ItemCards path={path} /* i18n-ignore: which noun, not text; ItemCard says “section” in its own messages */ noun="section" describe={describe} renderBody={renderBody} onAdd={setPalette} added={added} />
      <Button size="sm" variant="quiet" icon="plus" className="app-add" onClick={() => setPalette(items.length)} disabled={blocks.length === 0}>
        {/* i18n: Button under a page's sections in the form; it opens the Add a section dialog. Short. */ intl.formatMessage({ id: "kx4ykffi", defaultMessage: "Add section" })}
      </Button>
      <SectionPalette open={palette !== null} onClose={() => setPalette(null)} blocks={blocks} position={positionOf(palette ?? items.length)} onPick={add} />
    </section>
  );
}
