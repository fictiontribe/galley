import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Field, FieldPath, JsonValue } from "@galley/core/types";
import { useIntl } from "react-intl";
import { plural } from "@/lib/format";
import type { DataSourceSummary } from "@galley/core/api";
import { Button, EditMark, IconButton, Input, Skeleton } from "@/ui";
import { ToolButton } from "@/ui/form/ToolButton";
import { useEditCount, useForm, useFormValue } from "../form/context";
import { insertId, moveId, newItemId, removeId } from "../form/ids";
import { insertOp, moveOp, removeOp } from "../form/ops";
import { newListItem } from "../form/scaffold";
import { itemSummary } from "../form/summary";
import { asText, useBinding } from "./binding";
import { type FieldProps } from "./common";
import { DataSourceOffNote, DataSourceRowPicker, useListSource } from "./DataSourceField";
import { FieldControl } from "./FieldControl";
import { FieldList } from "./FieldList";
import { FieldShell, RequiredMark } from "./FieldShell";
import { ItemCards } from "./items/ItemCards";
import { useItemIds } from "./items/useItemIds";

const SIMPLE = new Set(["string", "text", "url", "number", "date", "datetime", "select", "color", "reference"]);
const EMPTY: JsonValue[] = [];
const NO_FIELDS: Field[] = [];

/** `label`: what the site's config calls one item ("Tag"), or null when it doesn't say. */
function SimpleRow({ of, path, index, total, label, onMove, onRemove, autoFocus, source }: { of: Field; path: FieldPath; index: number; total: number; label: string | null; onMove: (from: number, to: number) => void; onRemove: (index: number) => void; autoFocus: boolean; source: DataSourceSummary | null }) {
  const intl = useIntl();
  const number = index + 1;
  const item = label?.toLowerCase() ?? "";
  const name =
    label === null
      ? /* i18n: Screen reader name of a row of a list field whose items the site's config doesn't name. {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "sfygyt9s", defaultMessage: "Item {number}" }, { number })
      : /* i18n: Screen reader name of a row of a list field. {item} is what the site's config calls one item, such as “Tag”; {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "ayopkbwh", defaultMessage: "{item} {number}" }, { item: label, number });
  const { value, change, commit, focus } = useBinding({ ...of, required: true }, path, Boolean(source));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const numeric = of.type === "number";
  return (
    <li className={source ? "app-simple-list__row app-simple-list__row--pick" : "app-simple-list__row"}>
      {source && of.dataSource ? (
        // Each item is one value from the source; a row left empty stays empty rather than writing a guess.
        <DataSourceRowPicker sourceId={of.dataSource} source={source} value={value} noun={label ?? ""} label={name} onChange={(next) => change(next ?? "")} onFocus={focus} autoFocus={autoFocus} />
      ) : (
        <Input
          ref={input}
          size="sm"
          aria-label={name}
          inputMode={numeric ? "decimal" : undefined}
          value={asText(value)}
          onChange={(event) => {
            const text = event.target.value;
            if (numeric && text.trim() !== "" && Number.isFinite(Number(text))) change(Number(text));
            else change(text);
          }}
          onBlur={commit}
          onFocus={focus}
        />
      )}
      <ToolButton
        icon="arrow-up"
        label={
          label === null
            ? /* i18n: Button beside a row of a list field whose items the site's config doesn't name (tooltip and screen reader name). {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "d6f80mkk", defaultMessage: "Move item {number} up" }, { number })
            : /* i18n: Button beside a row of a list field (tooltip and screen reader name). {item} is what the site calls one item, in lower case, such as “tag”; {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "wx9tw718", defaultMessage: "Move {item} {number} up" }, { item, number })
        }
        disabled={index === 0}
        onClick={() => onMove(index, index - 1)}
      />
      <ToolButton
        icon="arrow-down"
        label={
          label === null
            ? /* i18n: Button beside a row of a list field whose items the site's config doesn't name (tooltip and screen reader name). {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "py6jcagk", defaultMessage: "Move item {number} down" }, { number })
            : /* i18n: Button beside a row of a list field (tooltip and screen reader name). {item} is what the site calls one item, in lower case, such as “tag”; {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "bo72i39v", defaultMessage: "Move {item} {number} down" }, { item, number })
        }
        disabled={index === total - 1}
        onClick={() => onMove(index, index + 1)}
      />
      <IconButton
        icon="close"
        label={
          label === null
            ? /* i18n: Button beside a row of a list field whose items the site's config doesn't name (tooltip and screen reader name). {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "tjuqh5z0", defaultMessage: "Remove item {number}" }, { number })
            : /* i18n: Button beside a row of a list field (tooltip and screen reader name). {item} is what the site calls one item, in lower case, such as “tag”; {number} is the row's place, counted from 1. */ intl.formatMessage({ id: "v1yyy5dx", defaultMessage: "Remove {item} {number}" }, { item, number })
        }
        onClick={() => onRemove(index)}
      />
    </li>
  );
}

/** A list of short values (strings, links, numbers): one compact row each. */
function SimpleList({ field, path, showKey }: FieldProps) {
  const intl = useIntl();
  const { store } = useForm();
  const of: Field = field.of ?? {
    key: "item",
    // i18n: What one item of a list is called when the site's config doesn't say. Short.
    label: intl.formatMessage({ id: "ayu1l0h9", defaultMessage: "Item" }),
    type: "string",
    required: false,
    source: "inferred",
  };
  const value = useFormValue(path);
  const items = Array.isArray(value) ? value : EMPTY;
  const { ids, expect } = useItemIds(items);
  const [focusId, setFocusId] = useState<string | null>(null);
  const picking = useListSource(of);

  const move = (from: number, to: number) => {
    expect(moveId(ids, from, to));
    store.actions.apply(moveOp(path, from, to));
  };
  const remove = (index: number) => {
    expect(removeId(ids, index));
    store.actions.apply(removeOp(path, index));
  };
  const add = () => {
    const id = newItemId();
    expect(insertId(ids, items.length, id));
    store.actions.apply(insertOp(path, items.length, newListItem(of)));
    setFocusId(id);
  };

  if (picking.loading) {
    return (
      <FieldShell field={field} path={path} showKey={showKey} group>
        <Skeleton height={32} />
      </FieldShell>
    );
  }
  return (
    <FieldShell field={field} path={path} showKey={showKey} group note={picking.sourceId && !picking.source ? <DataSourceOffNote sourceId={picking.sourceId} /> : undefined}>
      {items.length > 0 ? (
        <ol className="app-simple-list">
          {items.map((_, index) => {
            const id = ids[index] ?? String(index);
            return <SimpleRow key={id} of={of} path={[...path, index]} index={index} total={items.length} label={field.of ? of.label : null} onMove={move} onRemove={remove} autoFocus={focusId === id} source={picking.source} />;
          })}
        </ol>
      ) : null}
      <Button size="sm" variant="quiet" icon="plus" className="app-add" onClick={add}>
        {field.of
          ? /* i18n: Button under a list field that adds a row. {item} is what the site calls one item, in lower case, such as “tag”. Short. */ intl.formatMessage({ id: "gs59lwu0", defaultMessage: "Add {item}" }, { item: of.label.toLowerCase() })
          : /* i18n: Button under a list field whose items the site's config doesn't name: adds a row. Short. */ intl.formatMessage({ id: "rhfizyvh", defaultMessage: "Add item" })}
      </Button>
    </FieldShell>
  );
}

/** A list of groups (FAQ questions, pricing plans, links): folding cards, reorderable. */
function CardList({ field, of, path, showKey }: FieldProps & { of: Field }) {
  const intl = useIntl();
  const { store } = useForm();
  const value = useFormValue(path);
  const length = Array.isArray(value) ? value.length : 0;
  const edits = useEditCount(path);
  const [added, setAdded] = useState<{ index: number; token: number } | null>(null);
  const one = of.label.toLowerCase();
  const noun = useMemo(() => ({ one }), [one]);
  const pathRef = useRef(path);
  pathRef.current = path;

  const describe = useCallback(
    (item: JsonValue | undefined, index: number) => ({
      // i18n: Title of a card in a list field. {item} is what the site's config calls one item, such as “Question”; {number} is the card's place, counted from 1.
      label: intl.formatMessage({ id: "w2lzh1i5", defaultMessage: "{item} {number}" }, { item: of.label, number: index + 1 }),
      summary: itemSummary(item, of.fields),
      key: `${field.key}[${index}]`,
    }),
    [of, field.key, intl],
  );
  const renderBody = useCallback(
    (itemPath: FieldPath) => (of.type === "object" ? <FieldList fields={of.fields ?? NO_FIELDS} basePath={itemPath} /> : <FieldControl field={of} path={itemPath} />),
    [of],
  );
  const onAdd = useCallback(
    (index: number) => {
      store.actions.apply(insertOp(pathRef.current, index, newListItem(of)));
      setAdded({ index, token: Date.now() });
    },
    [store, of],
  );

  return (
    <section className="app-list" data-path={path.join(".")}>
      <div className="app-list__head">
        <span className="g-label">
          {field.label}
          {field.required ? <RequiredMark /> : null}
        </span>
        {showKey ? <span className="g-field__key">{field.key}</span> : null}
        <span className="g-hint">
          {intl.formatMessage(
            /* i18n: Beside a list field's name in the form: how many items it has. {one} and {many} are what the site calls one and many items,
               in lower case, such as “question” and “questions”. */
            { id: "bb4eqocp", defaultMessage: "{count, plural, one {# {one}} other {# {many}}}" },
            { count: length, one, many: plural(one) },
          )}
        </span>
        {edits > 0 ? (
          <EditMark>{/* i18n: Badge beside a list field in the form: how many of its items' fields were edited since the last publish. Short. */ intl.formatMessage({ id: "jcstthcs", defaultMessage: "{count, plural, =1 {Edited} other {# edits}}" }, { count: edits })}</EditMark>
        ) : null}
      </div>
      <ItemCards path={path} noun={noun} describe={describe} renderBody={renderBody} onAdd={onAdd} added={added} />
      <Button size="sm" variant="quiet" icon="plus" className="app-add" onClick={() => onAdd(length)}>
        {/* i18n: Button under a list field that adds an item. {item} is what the site calls one item, in lower case, such as “question”. Short. */ intl.formatMessage({ id: "i7ri1pto", defaultMessage: "Add {item}" }, { item: one })}
      </Button>
    </section>
  );
}

/** `list`: compact rows for short values, cards for groups. */
export function ListField(props: FieldProps) {
  const of = props.field.of;
  if (!of || SIMPLE.has(of.type)) return <SimpleList {...props} />;
  return <CardList {...props} of={of} />;
}
