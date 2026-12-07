import { useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate } from "react-router-dom";
import { api, errorShape } from "@/lib/api";
import { storeWrittenEntry } from "@/lib/entryWrites";
import { useQuery } from "@/lib/query";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Button, Field, Popover, Select } from "@/ui";
import { useNameOf } from "@/lib/names";
import { embedSnippet, formSlots, pagesToOffer, sectionFor, slotAdvice, slotsFor, usedOnWords, type FormSlot } from "../logic/embed";
import { FORMS_COLLECTION, formsCollection } from "../logic/locate";

const slotKey = (slot: FormSlot) => `${slot.collection}/${slot.listKey}/${slot.blockType}`;

function AddToPage({ siteId, slots, formId, onDone }: { siteId: string; slots: readonly FormSlot[]; formId: string; onDone: () => void }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const model = useSite((s) => s.detail?.model);
  const name = useNameOf();
  const [kind, setKind] = useState("");
  // The best kind of section for this form unless the person picks another.
  const slot = slots.find((candidate) => slotKey(candidate) === kind) ?? (slots[0] as FormSlot);
  const pages = useQuery([...keys.entries(siteId, slot.collection), "for-form"], () => api("GET /api/sites/:siteId/entries", { params: { siteId }, query: { collection: slot.collection, limit: 200, sort: "title", order: "asc" } }));
  // Where the form already is: the forms list's own request (the same cache), so "Used on" and this agree.
  const forms = formsCollection(model);
  const list = useQuery([...keys.entries(siteId, forms?.id ?? FORMS_COLLECTION), "forms"], () => api("GET /api/sites/:siteId/forms", { params: { siteId } }));
  const usedOn = list.data?.forms.find((item) => item.id === formId)?.pages ?? [];
  const loading = pages.loading || list.loading;
  // Nothing is offered until both are in (or the forms list has failed): a page that already has the form must never be the one suggested.
  const offered = loading ? [] : pagesToOffer(pages.data?.items ?? [], usedOn);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = offered.some((item) => item.path === path) ? path : (offered[0]?.path ?? "");
  const add = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      const entry = await api("GET /api/sites/:siteId/entry", { params: { siteId }, query: { path: chosen } });
      const items = entry.data[slot.listKey];
      const at = Array.isArray(items) ? items.length : 0;
      const result = await api("PATCH /api/sites/:siteId/entry", { params: { siteId }, query: { path: chosen }, body: { baseHash: entry.hash, ops: [{ op: "insert", path: [slot.listKey], index: at, value: sectionFor(slot, formId) }] } });
      storeWrittenEntry(siteId, result.entry);
      onDone();
      notify({
        tone: "neutral",
        // i18n: Forms, Use this form: toast title after adding the form to a page. {page} is the page's name.
        title: intl.formatMessage({ id: "il00iuy0", defaultMessage: "Form added to {page}" }, { page: name({ path: chosen, title: entry.title, url: entry.url }) }),
        /* i18n: Forms, Use this form: toast body after adding the form to a page. {section} is the section type's name in lower
           case (contact, form); the editor is where the page is edited. */
        body: intl.formatMessage({ id: "lhxlyloe", defaultMessage: "It’s the last {section} section on the page. Move it in the editor." }, { section: slot.blockLabel.toLowerCase() }),
        action: { label: /* i18n: Forms, Use this form: toast button that opens the page in the editor. Short. */ intl.formatMessage({ id: "pz6l5mqk", defaultMessage: "Open the page" }), onClick: () => navigate(`/sites/${siteId}/edit?path=${encodeURIComponent(chosen)}`) },
        duration: 10000,
      });
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Forms, Use this form: toast title when adding the form to a page failed; the body is the server's reason. */ intl.formatMessage({ id: "z5wk3h49", defaultMessage: "Couldn’t add the form to the page" }), body: errorShape(error).message });
    } finally {
      setBusy(false);
    }
  };
  const where = usedOn.length ? (
    <p className="kit-pop__body">
      {usedOnWords(usedOn.map(name))}{" "}
      {usedOn.length === 1 ? (
        <Link className="g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(usedOn[0]!.path)}`} onClick={onDone}>
          {/* i18n: Forms, Use this form: link to the one page that already shows the form, after the sentence naming it. Short. */ intl.formatMessage({ id: "kkmq2gkr", defaultMessage: "Open the page" })}
        </Link>
      ) : null}
    </p>
  ) : null;
  // Every page that could have it has it already: say where, rather than offer to add it twice.
  if (!loading && offered.length === 0 && usedOn.length > 0) return where;
  return (
    <div className="kit-embed__add">
      {where}
      {slots.length > 1 ? (
        <Field
          // i18n: Forms, Use this form: label of the choice of kind of section to add the form as (shown when the site has several).
          label={intl.formatMessage({ id: "k6kqm8yt", defaultMessage: "Add it as a section" })}
        >
          <Select value={slotKey(slot)} options={slots.map((candidate) => ({
              value: slotKey(candidate),
              label: /* i18n: Forms, Use this form: one kind of section in the menu. {section} is the section type's name (Form, Contact); {collection} is the collection whose pages have it (Pages, Lookbooks). */ intl.formatMessage(
                { id: "gpkor4i1", defaultMessage: "{section} ({collection})" },
                { section: candidate.blockLabel, collection: candidate.collectionLabel },
              ),
            }))} onChange={(value) => { setKind(value); setPath(""); }} />
        </Field>
      ) : null}
      <Field
        label={
          slots.length > 1
            ? /* i18n: Forms, Use this form: label of the choice of page, under the choice of kind of section. Short. */ intl.formatMessage({ id: "zvheqigs", defaultMessage: "On the page" })
            : usedOn.length
              ? /* i18n: Forms, Use this form: label of the choice of page, when the form is on a page already. {section} is the section type's name (Contact, Form). */ intl.formatMessage(
                  { id: "mxgzxte5", defaultMessage: "Add it to another page, as a “{section}” section" },
                  { section: slot.blockLabel },
                )
              : /* i18n: Forms, Use this form: label of the choice of page, which follows it. {section} is the section type's name (Contact, Form). */ intl.formatMessage(
                  { id: "xzs7qpe6", defaultMessage: "Add it as a “{section}” section to" },
                  { section: slot.blockLabel },
                )
        }
      >
        <Select
          value={chosen}
          options={offered.map((item) => ({ value: item.path, label: name(item) }))}
          placeholder={loading ? /* i18n: Forms, Use this form: the page menu while the site's pages load. */ intl.formatMessage({ id: "te5cdlp5", defaultMessage: "Loading pages…" }) : undefined}
          onChange={setPath}
        />
      </Field>
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        // i18n: Forms, Use this form: the “Add to page” button while it works.
        busyLabel={intl.formatMessage({ id: "l1xucsve", defaultMessage: "Adding…" })}
        disabled={!chosen || loading}
        onClick={() => void add()}
      >
        {/* i18n: Forms, Use this form: button that adds the form to the chosen page as a section. Short. */ intl.formatMessage({ id: "o3sb0wkg", defaultMessage: "Add to page" })}
      </Button>
    </div>
  );
}

/** "Use this form": which sections on this site show a form, adding it to a page, and the snippet for developers. */
export function UseThisForm({ siteId, formId }: { siteId: string; formId: string }) {
  const intl = useIntl();
  const model = useSite((s) => s.detail?.model);
  const slots = useMemo(() => slotsFor(formSlots(model), formId), [model, formId]);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const snippet = embedSnippet(formId);
  const copy = () => {
    void navigator.clipboard?.writeText(snippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <>
      <Button ref={anchor} size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {/* i18n: Form builder: button that opens a popover for putting the form on a page. Short. */ intl.formatMessage({ id: "f5y589wh", defaultMessage: "Use this form" })}
      </Button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        // i18n: Form builder: screen reader label of the Use this form popover.
        aria-label={intl.formatMessage({ id: "ti7nq47p", defaultMessage: "Use this form" })}
        className="kit-pop kit-embed"
      >
        <p className="kit-pop__title">{/* i18n: Forms, Use this form: the popover's title. */ intl.formatMessage({ id: "homrpc62", defaultMessage: "Put this form on a page" })}</p>
        {slots.length > 0 ? (
          <>
            <p className="kit-pop__body">
              {slotAdvice(slots, formId)}
            </p>
            <AddToPage siteId={siteId} slots={slots} formId={formId} onDone={() => setOpen(false)} />
          </>
        ) : (
          <p className="kit-pop__body">
            {/* i18n: Forms, Use this form: when no kind of section on the site shows a form. The snippet is code a developer copies, below. */ intl.formatMessage({
              id: "qfrwzwgy",
              defaultMessage: "No section on this site shows a form yet. A developer adds one once, with the snippet below; then you can add forms to pages here.",
            })}
          </p>
        )}
        <details className="app-details kit-embed__dev">
          <summary>{/* i18n: Forms, Use this form: a folded section with the code that shows the form on a page. */ intl.formatMessage({ id: "ao10zz0m", defaultMessage: "For developers" })}</summary>
          <pre className="kit-embed__code">
            <code>{snippet}</code>
          </pre>
          <Button size="sm" variant="quiet" icon="copy" onClick={copy}>
            {copied
              ? /* i18n: Forms, Use this form: the Copy button for a moment after it copied the code. Short. */ intl.formatMessage({ id: "c70hamu8", defaultMessage: "Copied" })
              : /* i18n: Forms, Use this form: button that copies the code that shows the form on a page. Short. */ intl.formatMessage({ id: "zs8mz7m8", defaultMessage: "Copy" })}
          </Button>
        </details>
      </Popover>
    </>
  );
}
