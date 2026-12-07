import { useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { Entry } from "@galley/core/types";
import { useFormState, useFormValue } from "@/features/content/form/context";
import { ConflictNotice, SaveErrorNotice } from "@/features/content/form/FormNotices";
import { useTopBar } from "@/app/chrome";
import { message } from "@/lib/intl";
import { useSite } from "@/lib/stores/site";
import { Icon, ProofMark, TabPanel, Tabs, Toggle } from "@/ui";
import { formChangeMarks } from "../logic/marks";
import { isObject, readForm } from "../logic/json";
import { fileNoun, formIdOf } from "../logic/locate";
import { AskBox } from "../file/AskBox";
import { AssistantPanel } from "../file/AssistantPanel";
import { KitFile } from "../file/KitFile";
import { Canvas } from "../canvas/Canvas";
import type { Labels } from "../canvas/FieldPreview";
import { Inspector } from "../inspector/Inspector";
import { Destinations } from "../destinations/Destinations";
import { AfterSending } from "../after/AfterSending";
import { TestRun } from "../test/TestRun";
import { UseThisForm } from "../embed/UseThisForm";
import { BuilderContext, createBuilderStore, useBuilder, type BuilderTab } from "./builderState";
import { Palette } from "./Palette";
import { SettingsLink } from "@/features/accounts/SettingsLink";

const EXAMPLES = [
  // i18n: Form builder: a sample request for the assistant (clicking it fills the box).
  message({ id: "wxvjbpng", defaultMessage: "Add a company size dropdown with five ranges and make phone optional" }),
  // i18n: Form builder: a sample request for the assistant (clicking it fills the box). HubSpot is a product name; “the usual names” are the field names HubSpot expects.
  message({ id: "uq013ots", defaultMessage: "Send it to HubSpot as well, mapped to the usual names" }),
  // i18n: Form builder: a sample request for the assistant (clicking it fills the box). “About you” and “your project” are what the two steps would be about.
  message({ id: "mpqtu2ul", defaultMessage: "Split it into two steps: about you, then your project" }),
];

function SaveStatus() {
  const intl = useIntl();
  const busy = useFormState((state) => state.busy);
  return (
    <span className="kit-builder__status" role="status">
      {busy ? /* i18n: Form builder: beside the form's title while a change to the form's file is being saved. */ intl.formatMessage({ id: "pa1umxtm", defaultMessage: "Saving…" }) : ""}
    </span>
  );
}

const NOTE_MS = 9000;

function OutsideNote() {
  const intl = useIntl();
  const outside = useFormState((state) => state.outside);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!outside) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), NOTE_MS);
    return () => clearTimeout(timer);
  }, [outside]);
  if (!outside || !visible) return null;
  return (
    <p className="g-margin-note kit-note kit-builder__outside" role="status" key={outside.at}>
      <ProofMark kind="transpose" />
      <span>
        {outside.origin === "agent"
          ? /* i18n: Form builder: a note for a few seconds after the assistant changed the open form. */ intl.formatMessage({ id: "eoe4mjwf", defaultMessage: "The assistant changed this form. What it changed is marked for a moment." })
          : /* i18n: Form builder: a note for a few seconds after the open form's file changed outside the app (in a code editor, or by a pull). */ intl.formatMessage({ id: "mpv6vp7s", defaultMessage: "This form changed outside the app. It now shows the latest version." })}
      </span>
    </p>
  );
}

function TestToggle() {
  const intl = useIntl();
  const testing = useBuilder((s) => s.testing);
  const setTesting = useBuilder((s) => s.setTesting);
  return (
    <Toggle
      checked={testing}
      onChange={setTesting}
      // i18n: Form builder, Fields: a switch over the form that turns on a test run (fill in the form and send it without sending anything). Short.
      label={intl.formatMessage({ id: "tc70elkm", defaultMessage: "Test" })}
      description={testing ? /* i18n: Form builder: under the Test switch while it is on. */ intl.formatMessage({ id: "uf2cqcvd", defaultMessage: "Nothing is sent" }) : undefined}
    />
  );
}

function FieldsTab() {
  const intl = useIntl();
  const testing = useBuilder((s) => s.testing);
  const setTesting = useBuilder((s) => s.setTesting);
  const data = useFormState((state) => (testing ? state.data : null));
  const appearance = useFormValue(["appearance"]);
  const labels: Labels = isObject(appearance) && (appearance.labels === "floating" || appearance.labels === "hidden") ? appearance.labels : "above";
  const form = useMemo(() => (data ? readForm(data) : null), [data]);
  return (
    <div className="kit-fields">
      <Palette />
      <div className="kit-fields__centre">
        <div className="kit-fields__head">
          <TestToggle />
        </div>
        {testing && form ? <TestRun form={form} labels={labels} onDone={() => setTesting(false)} /> : <Canvas />}
      </div>
      <aside className="kit-fields__side" aria-label={/* i18n: Form builder: screen reader label of the right-hand panel with the selected field's or the form's settings. */ intl.formatMessage({ id: "l5z4q0ek", defaultMessage: "Settings" })}>
        {testing ? (
          <div className="kit-insp">
            <p className="g-eyebrow">{/* i18n: Form builder: heading of the right-hand panel while the Test switch is on. Short. */ intl.formatMessage({ id: "bm080vq7", defaultMessage: "Testing" })}</p>
            <p className="g-hint">
              {/* i18n: Form builder: the right-hand panel while the Test switch is on. Test is the switch's label. */ intl.formatMessage({
                id: "sf9zitjf",
                defaultMessage: "Fill in the form and send it. Answers are checked the way visitors’ are; the results show what each destination would receive. Switch Test off to keep editing.",
              })}
            </p>
          </div>
        ) : (
          <Inspector />
        )}
      </aside>
    </div>
  );
}

function BuilderBody({ siteId, entry }: { siteId: string; entry: Entry }) {
  const intl = useIntl();
  const tab = useBuilder((s) => s.tab);
  const setTab = useBuilder((s) => s.setTab);
  const name = useFormValue(["name"]);
  const fields = useFormValue(["fields"]);
  const destinations = useFormValue(["destinations"]);
  const after = useFormValue(["afterSubmit"]);
  const siteName = useSite((s) => s.detail?.name) ?? /* i18n: Form builder: the first breadcrumb in the top bar while the site's name is still loading. Short. */ intl.formatMessage({ id: "gj7amsox", defaultMessage: "Site" });
  const model = useSite((s) => s.detail?.model);
  const formId = formIdOf(entry.path);
  const capturing = Array.isArray(destinations) && destinations.some((destination) => isObject(destination) && destination.provider === "galley");
  const title = typeof name === "string" && name.trim() ? name : formId;
  useTopBar({
    crumbs: [
      { label: siteName, to: `/sites/${siteId}` },
      { label: /* i18n: Form builder: breadcrumb in the top bar back to Forms, the list of the site's forms. */ intl.formatMessage({ id: "fie0wzyb", defaultMessage: "Forms" }), to: `/sites/${siteId}/forms` },
      { label: title },
    ],
    ...(entry.status === "added"
      ? { tag: { label: /* i18n: Tag in the top bar beside an open form: its file is new, not yet published. Short. */ intl.formatMessage({ id: "ux6feret", defaultMessage: "New" }), tone: "insert" as const } }
      : entry.status === "modified"
        ? { tag: { label: /* i18n: Tag in the top bar beside an open form: it has changes not yet published. Short. */ intl.formatMessage({ id: "pcqw40i4", defaultMessage: "Edited" }), tone: "change" as const } }
        : {}),
  });
  const tabs = [
    { id: "fields", label: /* i18n: Form builder: tab with the form's fields. A count follows. Short. */ intl.formatMessage({ id: "dp1tcllz", defaultMessage: "Fields" }), count: Array.isArray(fields) ? fields.length : 0, quietCount: true },
    {
      id: "destinations",
      label: /* i18n: Form builder: tab with the form's destinations (the inbox, e-mail, a CRM, a webhook). A count follows. Short. */ intl.formatMessage({ id: "tat4f312", defaultMessage: "Where it goes" }),
      count: Array.isArray(destinations) ? destinations.length : 0,
      quietCount: true,
    },
    {
      id: "after",
      label: /* i18n: Form builder: tab with what happens after a visitor sends the form (a thank-you, a page to go to). A count follows. Short. */ intl.formatMessage({ id: "q058gav5", defaultMessage: "After sending" }),
      count: Array.isArray(after) ? after.length : 0,
      quietCount: true,
    },
  ];
  // i18n: Form builder: screen reader label and tooltip of the back arrow to Forms, the list of the site's forms.
  const allForms = intl.formatMessage({ id: "do2tbzv7", defaultMessage: "All forms" });
  return (
    <div className="kit-builder">
      <header className="kit-builder__bar">
        <Link to={`/sites/${siteId}/forms`} className="g-btn g-btn--quiet g-btn--sm g-btn--icon" aria-label={allForms} title={allForms}>
          <Icon name="chevron-left" />
        </Link>
        <div className="kit-builder__titles">
          <h1 className="kit-builder__title">{title}</h1>
          <span className="g-field__key">{entry.path}</span>
        </div>
        <SaveStatus />
        <span className="g-toolbar__spacer" />
        {capturing ? (
          <SettingsLink route="GET /api/sites/:siteId/inbox" className="g-btn g-btn--quiet g-btn--sm" to={`/sites/${siteId}/inbox?form=${encodeURIComponent(formId)}`} fallback={null}>
            {/* i18n: Form builder: top bar button that opens the inbox filtered to this form's submissions. */ intl.formatMessage({ id: "mcdgk3a7", defaultMessage: "See submissions" })}
          </SettingsLink>
        ) : null}
        <UseThisForm siteId={siteId} formId={formId} />
      </header>
      <div className="kit-builder__tabs">
        <Tabs
          // i18n: Form builder: screen reader label of its tabs (Fields, Where it goes, After sending).
          label={intl.formatMessage({ id: "fjgj56id", defaultMessage: "Form builder" })}
          idBase="form-builder"
          items={tabs}
          value={tab}
          onChange={(next) => setTab(next as BuilderTab)}
        />
        <AskBox
          // i18n: Label of the box in the form builder that asks the assistant for a change to the form.
          label={intl.formatMessage({ id: "a45e3qzm", defaultMessage: "Ask about this form" })}
          // i18n: Put before a request to the assistant from the form builder, so it knows which file; shows in the chat as part of the person's message. {path} is the form file's path in the site.
          context={intl.formatMessage({ id: "nf26jl48", defaultMessage: "About the form in {path}:" }, { path: entry.path })}
          examples={EXAMPLES.map((example) => intl.formatMessage(example))}
          // i18n: Placeholder of the box in the form builder that asks the assistant for a change to the form.
          placeholder={intl.formatMessage({ id: "kagu09oo", defaultMessage: "Add a phone field, make it optional…" })}
        />
      </div>
      <div className="kit-builder__notices">
        <ConflictNotice fields={entry.fields} noun={fileNoun(model, entry.collection)} />
        <SaveErrorNotice />
        <OutsideNote />
      </div>
      <TabPanel idBase="form-builder" id="fields" value={tab} className="kit-builder__panel">
        {tab === "fields" ? <FieldsTab /> : null}
      </TabPanel>
      <TabPanel idBase="form-builder" id="destinations" value={tab} className="kit-builder__panel">
        {tab === "destinations" ? <Destinations siteId={siteId} formId={formId} /> : null}
      </TabPanel>
      <TabPanel idBase="form-builder" id="after" value={tab} className="kit-builder__panel">
        {tab === "after" ? <AfterSending siteId={siteId} /> : null}
      </TabPanel>
    </div>
  );
}

/** The form builder over one form file: fields, where it goes, after sending — every change an edit to that file. */
export function FormBuilder({ siteId, entry }: { siteId: string; entry: Entry }) {
  const [builder] = useState(() => createBuilderStore());
  return (
    <BuilderContext.Provider value={builder}>
      <KitFile siteId={siteId} entry={entry} marksFor={formChangeMarks}>
        <div className="kit-screen">
          <BuilderBody siteId={siteId} entry={entry} />
          <AssistantPanel siteId={siteId} entryPath={entry.path} />
        </div>
      </KitFile>
    </BuilderContext.Provider>
  );
}
