import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Collection, Entry, EntryTemplate, Field as FieldDef, JsonValue } from "@galley/core/types";
import { useIntl } from "react-intl";
import { api, errorShape, isApiFailure, rawFileUrl } from "@/lib/api";
import { useSite } from "@/lib/stores/site";
import { Button, Dialog, ErrorState, Field, Input, Select, Textarea, Toggle } from "@/ui";
import { TagInput } from "@/ui/form/TagInput";
import { MediaPicker } from "@/features/media/MediaPicker";
import { keyAddsToLabel, placeholderFor } from "../fields/common";
import { emptyValue } from "../form/scaffold";
import { cleanSlugInput, newEntryBody, slugProblem, suggestSlug, urlForSlug } from "./slug";

export interface NewEntryDialogProps {
  siteId: string;
  collection: Collection;
  open: boolean;
  onClose: () => void;
  onCreated: (entry: Entry) => void;
}

/** Types simple enough to ask for up front; the rest are filled in the form afterwards. */
const ASKABLE = new Set(["string", "text", "markdown", "url", "date", "datetime", "select", "number", "boolean", "image", "tags", "reference", "color"]);

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function startValue(field: FieldDef): JsonValue {
  if (field.type === "date") return today();
  if (field.type === "datetime") return `${today()}T09:00`;
  return emptyValue(field);
}

/** The title field: the collection's own, else its first required one-line field. */
function titleFieldOf(collection: Collection): FieldDef | undefined {
  return collection.fields.find((field) => field.key === collection.titleField) ?? collection.fields.find((field) => field.required && field.type === "string");
}

function RequiredControl({ field, value, onChange, siteId }: { field: FieldDef; value: JsonValue; onChange: (value: JsonValue) => void; siteId: string }) {
  const intl = useIntl();
  const [picking, setPicking] = useState(false);
  const text = typeof value === "string" ? value : value === null ? "" : String(value);
  switch (field.type) {
    case "text":
    case "markdown":
      return <Textarea value={text} rows={2} onChange={(event) => onChange(event.target.value)} />;
    case "date":
      return <Input type="date" value={text} onChange={(event) => onChange(event.target.value)} />;
    case "datetime":
      return <Input type="datetime-local" value={text} onChange={(event) => onChange(event.target.value)} />;
    case "number":
      return <Input inputMode="decimal" value={text} onChange={(event) => onChange(event.target.value === "" ? 0 : Number(event.target.value))} />;
    case "boolean":
      return <Toggle checked={value === true} onChange={onChange} />;
    case "select":
      return <Select value={text} placeholder={/* i18n: Placeholder of a choice field in the New entry dialog, before anything is chosen. Short. */ intl.formatMessage({ id: "mhyko4yj", defaultMessage: "Choose…" })} options={(field.options ?? []).map((option) => ({ value: option, label: option }))} onChange={onChange} />;
    case "tags":
      return (
        <TagInput
          tags={Array.isArray(value) ? value.map(String) : []}
          suggestions={field.options}
          onAdd={(tag) => onChange([...(Array.isArray(value) ? value : []), tag])}
          onRemove={(index) => onChange((Array.isArray(value) ? value : []).filter((_, at) => at !== index))}
        />
      );
    case "image":
      return (
        <span className="app-url">
          <Input mono value={text} /* i18n-ignore: a sample image path */ placeholder="/images/…" onChange={(event) => onChange(event.target.value)} />
          <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>
            {/* i18n: Button beside an image field in the New entry dialog: pick an image from Media. Short. */ intl.formatMessage({ id: "ibetuu7a", defaultMessage: "Choose…" })}
          </Button>
          <MediaPicker siteId={siteId} open={picking} onClose={() => setPicking(false)} onPick={(url) => onChange(url)} />
        </span>
      );
    case "url":
      return (
        <span className="app-url">
          <Input value={text} placeholder={placeholderFor(field)} onChange={(event) => onChange(event.target.value)} />
          <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>
            {/* i18n: Button beside a link field in the New entry dialog: pick a file from Media, or upload one, and link to it. Short. */ intl.formatMessage({ id: "dpuf4ivn", defaultMessage: "Choose a file…" })}
          </Button>
          <MediaPicker siteId={siteId} open={picking} kind="all" current={text} onClose={() => setPicking(false)} onPick={(url) => onChange(url)} />
        </span>
      );
    default:
      return <Input value={text} placeholder={placeholderFor(field)} onChange={(event) => onChange(event.target.value)} />;
  }
}

const NO_TEMPLATES: EntryTemplate[] = [];

/**
 * "Start from": a blank entry, or one of the ready-made pages the site's
 * galley.config.json declares for this collection (`templates`). Native
 * radios, so arrow keys move between them and the choice is announced.
 */
function StartFrom({ siteId, templates, value, onChange }: { siteId: string; templates: EntryTemplate[]; value: string; onChange: (id: string) => void }) {
  const intl = useIntl();
  const blank: Pick<EntryTemplate, "id" | "label" | "description" | "thumbnail"> = {
    id: "",
    // i18n: The first choice under Start from in the New entry dialog: an empty entry rather than a ready-made page. Short.
    label: intl.formatMessage({ id: "dbad3gaj", defaultMessage: "Blank" }),
    // i18n: Under Blank in the New entry dialog's Start from choices.
    description: intl.formatMessage({ id: "fox5x8t6", defaultMessage: "Only what you fill in here." }),
  };
  const options = [blank, ...templates];
  return (
    <fieldset className="app-start">
      <legend className="g-label">{/* i18n: Label of the New entry dialog's choices of a blank entry or a ready-made page (a template). Short. */ intl.formatMessage({ id: "s3wfxw0d", defaultMessage: "Start from" })}</legend>
      <div className="app-start__list">
        {options.map((option) => (
          <label key={option.id || "blank"} className={value === option.id ? "app-start__option app-start__option--on" : "app-start__option"}>
            <input type="radio" name="new-entry-start" value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} />
            <span className="app-start__thumb" aria-hidden="true">
              {option.thumbnail ? <img src={rawFileUrl(siteId, option.thumbnail)} alt="" loading="lazy" /> : null}
            </span>
            <span className="app-start__text">
              <span className="app-start__label">{option.label}</span>
              {option.description ? <span className="app-start__description">{option.description}</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** "New post": where it starts from (blank or a template), the title, the address it will have (editable), and any other required fields. */
export function NewEntryDialog({ siteId, collection, open, onClose, onCreated }: NewEntryDialogProps) {
  const intl = useIntl();
  const titleField = useMemo(() => titleFieldOf(collection), [collection]);
  const asked = useMemo(() => collection.fields.filter((field) => field.required && !field.hidden && field.key !== titleField?.key && ASKABLE.has(field.type)), [collection, titleField]);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [values, setValues] = useState<Record<string, JsonValue>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [slugTaken, setSlugTaken] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const allTemplates = useSite((s) => s.detail?.model.templates) ?? NO_TEMPLATES;
  const templates = useMemo(() => allTemplates.filter((template) => template.collection === collection.id), [allTemplates, collection.id]);
  const [template, setTemplate] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setSlug("");
    setSlugEdited(false);
    setValues(Object.fromEntries(asked.map((field) => [field.key, startValue(field)])));
    setError(null);
    setSlugTaken(null);
    setTried(false);
    setTemplate("");
  }, [open, asked]);

  const shownSlug = slugEdited ? slug : suggestSlug(title);
  const problem = slugProblem(shownSlug);
  const url = urlForSlug(collection.url, shownSlug);
  const prefix = collection.url ? collection.url.split("{slug}")[0] ?? "/" : `${collection.path}/`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!title.trim() || problem) return;
    setBusy(true);
    setError(null);
    setSlugTaken(null);
    try {
      const entry = await api("POST /api/sites/:siteId/entries", {
        params: { siteId },
        body: newEntryBody({ collection, slug: shownSlug, title, titleKey: titleField?.key, values, template }),
      });
      onCreated(entry);
    } catch (caught) {
      if (isApiFailure(caught) && caught.shape.code === "conflict") setSlugTaken(caught.shape.message);
      else setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const singular = collection.singular;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: Title of the dialog that adds an entry to a collection. {one} is what one entry is called, from the site's config, such as “post”.
      title={intl.formatMessage({ id: "ej64ahb4", defaultMessage: "New {one}" }, { one: singular })}
      size="md"
      initialFocus={titleInput}
      dismissible={!busy}
      className="app-new-entry"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {/* i18n: Button that closes the New entry dialog without adding anything. Short. */ intl.formatMessage({ id: "ylwsapia", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="new-entry-form"
            busy={busy}
            // i18n: The New entry dialog's Create button while the entry is being added. Short.
            busyLabel={intl.formatMessage({ id: "bb5lyxxj", defaultMessage: "Creating" })}
          >
            {/* i18n: Button that adds the entry in the New entry dialog. {one} is what one entry is called, from the site's config, such as “post”. Short. */ intl.formatMessage({ id: "fqeedhy6", defaultMessage: "Create {one}" }, { one: singular })}
          </Button>
        </>
      }
    >
      <form id="new-entry-form" className="app-form-stack" onSubmit={(event) => void submit(event)} noValidate>
        {templates.length > 0 ? <StartFrom siteId={siteId} templates={templates} value={template} onChange={setTemplate} /> : null}
        <Field
          label={titleField?.label ?? /* i18n: Label of the title box in the New entry dialog, when the site doesn't name its title field. Short. */ intl.formatMessage({ id: "lrdw7vsk", defaultMessage: "Title" })}
          error={
            tried && !title.trim()
              ? titleField
                ? /* i18n: Error under the title box of the New entry dialog when it is empty. {one} is what one entry is called, from the site's config, such as “post”; {field} is the title field's name from the site's config, in lower case, such as “headline”. */ intl.formatMessage({ id: "vrf2dhaq", defaultMessage: "Give the {one} a {field}." }, { one: singular, field: titleField.label.toLowerCase() })
                : /* i18n: Error under the title box of the New entry dialog when it is empty. {one} is what one entry is called, from the site's config, such as “post”. */ intl.formatMessage({ id: "n6f02ri5", defaultMessage: "Give the {one} a title." }, { one: singular })
              : undefined
          }
        >
          <Input ref={titleInput} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={titleField ? placeholderFor(titleField) : undefined} />
        </Field>
        <Field
          // i18n: Label of the box for a new entry's address (its slug, the last part of its URL). Short.
          label={intl.formatMessage({ id: "smx57edl", defaultMessage: "Address" })}
          hint={
            url
              ? /* i18n: Under the Address box of the New entry dialog. {url} is the page's address on the site, such as /blog/spring-open-day/. */ intl.formatMessage({ id: "prxuiwgd", defaultMessage: "It will be at {url}" }, { url })
              : /* i18n: Under the Address box of the New entry dialog, for an entry that isn't a page. {slug} is the address typed (… while empty); {label} is the collection's name, from the site's config. */ intl.formatMessage({ id: "ouf8l48k", defaultMessage: "Saved as {slug} in {label}" }, { slug: shownSlug || "…", label: collection.label })
          }
          error={slugTaken ? `${slugTaken}` : tried || slugEdited ? (problem ?? undefined) : undefined}
        >
          <span className="app-slug">
            <span className="app-slug__prefix" aria-hidden="true">
              {prefix}
            </span>
            <Input
              mono
              value={shownSlug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlugTaken(null);
                setSlug(cleanSlugInput(event.target.value));
              }}
            />
          </span>
        </Field>
        {(template ? [] : asked).map((field) => (
          <Field key={field.key} label={field.label} fieldKey={keyAddsToLabel(field.key, field.label) ? field.key : undefined} hint={field.description}>
            <RequiredControl field={field} siteId={siteId} value={values[field.key] ?? null} onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))} />
          </Field>
        ))}
        {error ? (
          <ErrorState
            compact
            // i18n: Error title in the New entry dialog. {one} is what one entry is called, from the site's config, such as “post”.
            title={intl.formatMessage({ id: "zas770wt", defaultMessage: "Couldn’t create the {one}" }, { one: singular })}
            error={error}
            // i18n: Error text in the New entry dialog. {reason} is why, a sentence of its own from the server.
            message={intl.formatMessage({ id: "ioson2f4", defaultMessage: "{reason} Nothing was added." }, { reason: errorShape(error).message })}
          />
        ) : null}
      </form>
    </Dialog>
  );
}
