import { useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import type { FormListItem } from "@galley/core/api";
import type { Collection } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { api, errorShape } from "@/lib/api";
import { invalidate, useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Button, ConfirmDialog, EmptyState, ErrorState, PageHeader, Skeleton } from "@/ui";
import { readForm, toJson, type JsonObject } from "../logic/json";
import { formIdOf } from "../logic/locate";
import { AiReadableOffer } from "../file/AiReadable";
import { InboxAddressStep } from "../file/InboxAddress";
import { FormRow } from "./FormRow";
import { NewFormDialog } from "./NewFormDialog";
import { useMay } from "@/lib/may";
import { useInboxForms } from "@/features/inbox/data";

/** Every form on the site, with "New form", duplicate and delete. */
export function FormList({ siteId, collection }: { siteId: string; collection: Collection }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const may = useMay();
  const publisher = may("POST /api/sites/:siteId/publish") ? "you" : "other";
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb in the top bar: the Forms screen. Short. */ intl.formatMessage({ id: "rihvxvtx", defaultMessage: "Forms" }) }] });
  // What visitors sent is read only by people who may: nobody else's list asks for it.
  const inbox = useInboxForms(may("GET /api/sites/:siteId/inbox") ? siteId : "");
  // One request for the whole list: every row's form, status and pages (it used to be two per form).
  // Under the entries key, so any change on the site refreshes it.
  const list = useQuery([...keys.entries(siteId, collection.id), "forms"], () => api("GET /api/sites/:siteId/forms", { params: { siteId } }));
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<FormListItem | null>(null);
  const items = list.data?.forms ?? [];
  const taken = items.map((item) => formIdOf(item.path));

  const duplicate = async (summary: FormListItem) => {
    try {
      const source = await api("GET /api/sites/:siteId/entry", { params: { siteId }, query: { path: summary.path } });
      const base = `${formIdOf(summary.path)}-copy`;
      let slug = base;
      for (let n = 2; taken.includes(slug); n++) slug = `${base}-${n}`;
      const form = readForm(source.data);
      // i18n-ignore: site content, the copy's name written into its file.
      const data = toJson({ ...source.data, name: `${form.name || formIdOf(summary.path)} (copy)` }) as JsonObject;
      await api("POST /api/sites/:siteId/entries", { params: { siteId }, body: { collection: collection.id, slug, data } });
      invalidate(keys.entries(siteId, collection.id));
      notify({
        tone: "neutral",
        // i18n: Forms: toast title after Duplicate made a copy of a form.
        title: intl.formatMessage({ id: "m8aceolt", defaultMessage: "Form duplicated" }),
        // i18n: Forms: toast body after Duplicate. {id} is the copy's form id, such as contact-copy.
        body: intl.formatMessage({ id: "kkw77p3w", defaultMessage: "The copy is “{id}”. It isn’t on any page yet." }, { id: slug }),
        action: { label: /* i18n: Forms: toast button that opens the copy of a form in the form builder. Short. */ intl.formatMessage({ id: "f4agbnb8", defaultMessage: "Open it" }), onClick: () => navigate(`/sites/${siteId}/forms/${slug}`) },
      });
    } catch (error) {
      notify({ tone: "danger", title: /* i18n: Forms: toast title when Duplicate failed; the body is the server's reason. */ intl.formatMessage({ id: "r3z56ll3", defaultMessage: "Couldn’t duplicate the form" }), body: errorShape(error).message });
    }
  };

  const remove = async () => {
    if (!deleting) return;
    const target = deleting;
    await api("DELETE /api/sites/:siteId/entry", { params: { siteId }, query: { path: target.path } });
    invalidate(keys.entries(siteId, collection.id));
    // i18n: Forms: toast title after a form was deleted. {name} is the form's name.
    const title = intl.formatMessage({ id: "f44kvyus", defaultMessage: "{name} deleted" }, { name: target.title });
    if (target.status === "added") {
      notify({ tone: "neutral", title });
      return;
    }
    notify({
      tone: "neutral",
      title,
      /* i18n: Forms: toast body after deleting a published form. Undo is the toast's button. {publisher} is you for someone
         who may publish, other for a Contributor; editor and owner are roles. */
      body: intl.formatMessage(
        { id: "j73q9325", defaultMessage: "It leaves the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. Until then, Undo brings it back." },
        { publisher },
      ),
      action: {
        // i18n: Forms: toast button that brings back a deleted form. Short.
        label: intl.formatMessage({ id: "pfv9qpzb", defaultMessage: "Undo" }),
        onClick: () =>
          void useChanges
            .getState()
            .discard([target.path])
            .then(() => invalidate(keys.entries(siteId, collection.id)))
            .catch((error: unknown) =>
              notify({ tone: "danger", title: /* i18n: Forms: toast title when Undo couldn't bring a deleted form back; the body is the server's reason. */ intl.formatMessage({ id: "s13hfxtw", defaultMessage: "Couldn’t bring it back" }), body: errorShape(error).message }),
            ),
      },
    });
  };

  let body;
  if (list.loading) {
    body = (
      <ul className="kit-rows" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <li key={index} className="kit-row">
            <Skeleton width={`${50 - index * 8}%`} height={14} />
          </li>
        ))}
      </ul>
    );
  } else if (list.status === "error" && !list.data) {
    body = (
      <ErrorState
        // i18n: Forms: when the list of forms couldn't be loaded; a Try again button follows.
        title={intl.formatMessage({ id: "fj3qzwjq", defaultMessage: "Couldn’t load the forms" })}
        error={list.error}
        onRetry={() => void list.refetch()}
      />
    );
  } else if (items.length === 0) {
    body = (
      <div className="app-card">
        <EmptyState
          // i18n: Forms: the heading of the empty list of forms.
          title={intl.formatMessage({ id: "yxv9xskq", defaultMessage: "No forms yet." })}
          // i18n: Forms: under “No forms yet.”. A form section is a section of a page that shows a form; a CRM is a sales tool such as HubSpot.
          body={intl.formatMessage({ id: "mu393a2l", defaultMessage: "Forms you build here can go on any page that has a form section, and send to your inbox or your CRM." })}
          actions={
            <Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>
              {/* i18n: Forms: button that opens the New form dialog. Short. */ intl.formatMessage({ id: "kfclhswu", defaultMessage: "New form" })}
            </Button>
          }
        />
      </div>
    );
  } else {
    body = (
      <ul
        className="kit-rows"
        // i18n: Forms: screen reader label of the list of the site's forms. Short.
        aria-label={intl.formatMessage({ id: "nuhi0bzj", defaultMessage: "Forms" })}
      >
        <li className="kit-row kit-row--head" aria-hidden="true">
          <span>{/* i18n: Forms: column heading over each form's name. Short. */ intl.formatMessage({ id: "iy9t5o65", defaultMessage: "Form" })}</span>
          <span>{/* i18n: Forms: column heading over where each form's submissions are sent (the inbox, HubSpot, a webhook). Short. */ intl.formatMessage({ id: "rnag40p6", defaultMessage: "Where submissions go" })}</span>
          <span>{/* i18n: Forms: column heading over how many fields each form has. Short. */ intl.formatMessage({ id: "j8j55u5b", defaultMessage: "Fields" })}</span>
          <span>{/* i18n: Forms: column heading over the pages each form is used on. Short. */ intl.formatMessage({ id: "l2a5o74d", defaultMessage: "Pages" })}</span>
          <span />
        </li>
        {items.map((summary) => (
          <FormRow
            key={summary.path}
            siteId={siteId}
            item={summary}
            unread={summary.definition?.destinations.some((destination) => destination.provider === "galley") && inbox.data ? (inbox.data.forms.find((entry) => entry.id === summary.id)?.unread ?? 0) : undefined}
            onDuplicate={(item) => void duplicate(item)}
            onDelete={setDeleting}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="app-screen">
      <div className="app-screen__inner">
        <PageHeader
          // i18n: Forms: the screen's heading.
          title={intl.formatMessage({ id: "g3qlctpw", defaultMessage: "Forms" })}
          /* i18n: Forms: under the screen's heading. Proof is the screen of changes waiting to be published. {publisher} is
             you for someone who may publish, other for a Contributor; editor and owner are roles. */
          description={intl.formatMessage(
            { id: "vgacvjyd", defaultMessage: "Each form is a file in the site, so every change shows in Proof and goes live when {publisher, select, you {you publish} other {an editor or owner publishes}}." },
            { publisher },
          )}
          actions={
            items.length > 0 ? (
              <Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>
                {/* i18n: Forms: button that opens the New form dialog. Short. */ intl.formatMessage({ id: "r2nis3mu", defaultMessage: "New form" })}
              </Button>
            ) : null
          }
        />
        <InboxAddressStep />
        {body}
        <AiReadableOffer />
      </div>
      <NewFormDialog siteId={siteId} collection={collection} open={creating} onClose={() => setCreating(false)} taken={taken} onCreated={(id) => navigate(`/sites/${siteId}/forms/${encodeURIComponent(id)}`)} />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={
          deleting
            ? /* i18n: Forms: title of the dialog that confirms deleting a form. {name} is the form's name. */ intl.formatMessage({ id: "y7jgzfgl", defaultMessage: "Delete {name}?" }, { name: deleting.title })
            : /* i18n: Forms: title of the dialog that confirms deleting a form, while it closes. */ intl.formatMessage({ id: "vv7114eu", defaultMessage: "Delete this form?" })
        }
        body={
          deleting?.status === "added"
            ? /* i18n: Forms: confirm-delete dialog, for a form not yet published. */ intl.formatMessage({
                id: "cma884iy",
                defaultMessage: "This form hasn’t been published, so deleting it can’t be undone. Pages that show it will show nothing in its place.",
              })
            : /* i18n: Forms: confirm-delete dialog, for a published form. {publisher} is you for someone who may publish, other for a Contributor; editor and owner are roles. */ intl.formatMessage(
                { id: "gd184o17", defaultMessage: "It stays on the live site until {publisher, select, you {you publish} other {an editor or owner publishes}}, and you can bring it back until then. Pages that show it will show nothing in its place." },
                { publisher },
              )
        }
        // i18n: Forms: the confirm-delete dialog's button. Short.
        confirmLabel={intl.formatMessage({ id: "w42tqfu4", defaultMessage: "Delete form" })}
        onConfirm={remove}
      />
    </div>
  );
}
