import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import type { Collection } from "@galley/core/types";
import { api } from "@/lib/api";
import { invalidate } from "@/lib/query";
import { storeWrittenEntry } from "@/lib/entryWrites";
import { keys } from "@/lib/sync";
import { Button, Dialog, Field, Input, cx } from "@/ui";
import { toJson, type JsonObject } from "../logic/json";
import { cleanFormId } from "../logic/locate";
import { FORM_STARTERS, type FormStarter } from "../logic/starters";

export interface NewFormDialogProps {
  siteId: string;
  collection: Collection;
  open: boolean;
  onClose: () => void;
  /** Ids already used, so the suggestion is free. */
  taken: readonly string[];
  onCreated: (formId: string) => void;
}

function freeId(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

/** "New form": start blank or from a starting point, name it, and it opens in the builder. */
export function NewFormDialog({ siteId, collection, open, onClose, taken, onCreated }: NewFormDialogProps) {
  const intl = useIntl();
  const [starter, setStarter] = useState<FormStarter>(FORM_STARTERS[0] as FormStarter);
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const first = FORM_STARTERS[0] as FormStarter;
    setStarter(first);
    setName(first.form.name);
    setId(freeId(first.suggestedId, taken));
    setIdTouched(false);
    setError(null);
  }, [open]);

  const pick = (next: FormStarter) => {
    setStarter(next);
    setName(next.form.name);
    if (!idTouched) setId(freeId(next.suggestedId, taken));
  };
  const clean = cleanFormId(id);
  const clash = taken.includes(clean);
  const create = async () => {
    if (!clean || clash) return;
    setBusy(true);
    setError(null);
    try {
      const data = toJson({ ...structuredClone(starter.form), name: name.trim() || starter.form.name }) as JsonObject;
      const entry = await api("POST /api/sites/:siteId/entries", { params: { siteId }, body: { collection: collection.id, slug: clean, data } });
      storeWrittenEntry(siteId, entry);
      invalidate(keys.entries(siteId, collection.id));
      onCreated(clean);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : /* i18n: New form dialog: under the form id when creating the form failed without a reason. */ intl.formatMessage({ id: "df3r7gxp", defaultMessage: "The form couldn’t be created." }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: New form dialog: its title.
      title={intl.formatMessage({ id: "p3au8qzk", defaultMessage: "New form" })}
      // i18n: New form dialog: under the title, above the starting points (Blank, Contact…).
      description={intl.formatMessage({ id: "mtnnr7nv", defaultMessage: "Start from scratch or from a common form. Every part can be changed afterwards." })}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: New form dialog: closes it without creating a form. */ intl.formatMessage({ id: "yt5kcxoh", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            // i18n: New form dialog: the “Create form” button while it works.
            busyLabel={intl.formatMessage({ id: "w9gq6q9h", defaultMessage: "Creating…" })}
            disabled={!clean || clash}
            onClick={() => void create()}
          >
            {/* i18n: New form dialog: the button that creates the form and opens it in the form builder. */ intl.formatMessage({ id: "asd07g7m", defaultMessage: "Create form" })}
          </Button>
        </>
      }
    >
      <div
        className="kit-starters"
        role="radiogroup"
        // i18n: New form dialog: screen reader label of the choice of starting point (Blank, Contact…).
        aria-label={intl.formatMessage({ id: "b4ep5zpm", defaultMessage: "Start from" })}
      >
        {FORM_STARTERS.map((item) => (
          <button key={item.id} type="button" role="radio" aria-checked={item.id === starter.id} className={cx("kit-starter", item.id === starter.id && "kit-starter--checked")} onClick={() => pick(item)}>
            <span className="kit-starter__name">{intl.formatMessage(item.label)}</span>
            <span className="kit-starter__description">{intl.formatMessage(item.description)}</span>
            <span className="kit-starter__count">
              {/* i18n: New form dialog: how many fields a starting point has. */ intl.formatMessage(
                { id: "t9z9612w", defaultMessage: "{count, plural, one {# field} other {# fields}}" },
                { count: item.form.fields.length },
              )}
            </span>
          </button>
        ))}
      </div>
      <div className="app-form-row">
        <Field
          // i18n: New form dialog: label of the new form's name. Short.
          label={intl.formatMessage({ id: "i3w3vcv3", defaultMessage: "Name" })}
        >
          <Input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (!idTouched) setId(freeId(cleanFormId(event.target.value) || starter.suggestedId, taken));
            }}
          />
        </Field>
        <Field
          // i18n: New form dialog: label of the new form's id, the name of its file (lowercase words and hyphens). Short.
          label={intl.formatMessage({ id: "uxbukbdb", defaultMessage: "Form id" })}
          hint={clash ? undefined : /* i18n: New form dialog: under Form id. */ intl.formatMessage({ id: "ks36aqz3", defaultMessage: "How pages refer to it. Lowercase words and hyphens." })}
          error={clash ? /* i18n: New form dialog: under Form id when another form has it. */ intl.formatMessage({ id: "jua9sa4m", defaultMessage: "Another form already uses this id." }) : error}
        >
          <Input
            mono
            value={id}
            onChange={(event) => {
              setIdTouched(true);
              setId(event.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-"));
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}
