import { useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useParams } from "react-router-dom";
import type { Entry } from "@galley/core/types";
import type { ScriptEntry } from "@galley/core/kit";
import "@/features/forms/forms.css";
import "./scripts.css";
import { useTopBar } from "@/app/chrome";
import { useForm, useFormState, useFormValue } from "@/features/content/form/context";
import { ConflictNotice, SaveErrorNotice } from "@/features/content/form/FormNotices";
import { insertOp } from "@/features/content/form/ops";
import { planMove, planRemove } from "@/features/content/fields/items/listPlan";
import { notify } from "@/lib/stores/toasts";
import { useSite } from "@/lib/stores/site";
import { Button, EmptyState, ErrorState, PageHeader, ProofMark, Skeleton } from "@/ui";
import { AskBox } from "@/features/forms/file/AskBox";
import { AssistantPanel } from "@/features/forms/file/AssistantPanel";
import { useAllowBuild, useBuildByOthers } from "@/features/forms/file/assistant";
import { useEdits, useScriptsDoc } from "@/features/forms/file/hooks";
import { KitFile, useKitEntry } from "@/features/forms/file/KitFile";
import { SetupLeftNotice, SetupState } from "@/features/forms/file/SetupState";
import { useListDrag } from "@/features/forms/file/useListDrag";
import { toJson } from "@/features/forms/logic/json";
import { fileNoun, scriptsFile } from "@/features/forms/logic/locate";
import { scriptChangeMarks } from "@/features/forms/logic/marks";
import { message } from "@/lib/intl";
import { AddScriptDialog } from "./AddScriptDialog";
import { ConsentCard } from "./ConsentCard";
import { scriptWarnings } from "./logic/duplicates";
import { scriptName } from "./logic/entries";
import { ScriptRow } from "./ScriptRow";
import { WhatLoadsWhere } from "./WhatLoadsWhere";
import { useMay } from "@/lib/may";

const PATH = ["scripts"];
/** Sample requests offered under the box that asks the assistant to change the scripts. */
const EXAMPLES = [
  // i18n: Scripts: a sample request for the assistant (clicking it fills the box). GA4 is Google Analytics 4; G-ABC123 is a sample id.
  message({ id: "z7nml5xz", defaultMessage: "Add GA4 with ID G-ABC123 and only load it after consent" }),
  // i18n: Scripts: a sample request for the assistant (clicking it fills the box). Consent Mode is Google's feature.
  message({ id: "zqckysfb", defaultMessage: "Turn on the built-in consent banner with Consent Mode" }),
  // i18n: Scripts: a sample request for the assistant (clicking it fills the box). /support/** is a page address pattern.
  message({ id: "zg7nvvep", defaultMessage: "Load the chat widget only on /support/**" }),
];

/** Lets go of what the server refused about the list's scripts: after a move, a removal or an addition its places mean other scripts. */
function useForgetScriptRefusals(): () => void {
  const { store } = useForm();
  return () => {
    for (const key of Object.keys(store.getState().refusals)) if (key === "scripts" || key.startsWith("scripts.")) store.actions.clearRefusal(key.split("."));
  };
}

function Installed({ open, setOpen, onAdd, warned, mayTurnOn }: { open: ReadonlySet<number>; setOpen: (next: ReadonlySet<number>) => void; onAdd: (() => void) | null; warned: ReadonlySet<number>; mayTurnOn: boolean }) {
  const intl = useIntl();
  const edits = useEdits();
  const forget = useForgetScriptRefusals();
  const publisher = useMay()("POST /api/sites/:siteId/publish") ? "you" : "other";
  const raw = useFormValue(PATH);
  const list = Array.isArray(raw) ? raw : [];
  const config = useScriptsDoc();
  const scroller = useRef<HTMLDivElement>(null);
  const move = (from: number, to: number) => {
    const plan = planMove(PATH, list.length, from, to);
    if (!plan) return;
    forget();
    edits.apply(...plan.ops);
    // Keep the open card open where it went.
    if (open.has(from)) setOpen(new Set([...open].filter((index) => index !== from).concat(to)));
  };
  const drag = useListDrag(scroller, move);
  const remove = (index: number) => {
    const plan = planRemove(PATH, list, index);
    const entry = config.scripts[index];
    if (!plan || !entry) return;
    forget();
    edits.apply(...plan.ops);
    setOpen(new Set());
    // Someone who may not turn a script on gets it back turned off: putting it back on would be refused.
    const backOff = entry.enabled && !mayTurnOn;
    const item = list[index];
    const undo = backOff && item && typeof item === "object" && !Array.isArray(item) ? [insertOp(PATH, index, { ...item, enabled: false })] : plan.undo;
    notify({
      tone: "neutral",
      // i18n: Toast title after a script was removed from the list. {name} is the script's name.
      title: intl.formatMessage({ id: "x9t3sjzs", defaultMessage: "{name} removed" }, { name: scriptName(entry) }),
      body: backOff
        ? intl.formatMessage(
            /* i18n: Toast body after removing a script that was on, for someone who may not turn scripts on (so Undo
               brings it back off). {publisher} is you for someone who may publish, other for a Contributor; editor
               and owner are roles. Undo is the toast's button. */
            { id: "jsngrac2", defaultMessage: "It stops loading on the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. Undo puts it back where it was, turned off." },
            { publisher },
          )
        : intl.formatMessage(
            /* i18n: Toast body after removing a script. {publisher} is you for someone who may publish, other for a
               Contributor; editor and owner are roles. Undo is the toast's button. */
            { id: "p979avkk", defaultMessage: "It stops loading on the site when {publisher, select, you {you publish} other {an editor or owner publishes}}. Undo puts it back where it was." },
            { publisher },
          ),
      action: {
        // i18n: Button in the toast after a script was removed; puts it back. Short.
        label: intl.formatMessage({ id: "ju5dzhmi", defaultMessage: "Undo" }),
        onClick: () => {
          forget();
          edits.apply(...undo);
        },
      },
      duration: 10000,
    });
  };
  const toggle = (index: number) => {
    const next = new Set(open);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setOpen(next);
  };
  if (list.length === 0) {
    return (
      <div className="app-card">
        <EmptyState
          // i18n: Scripts: title of the empty list.
          title={intl.formatMessage({ id: "btfl56r3", defaultMessage: "No scripts yet." })}
          body={intl.formatMessage(
            /* i18n: Scripts: the empty list's text. {publisher} is you for someone who may publish, other for a
               Contributor; editor and owner are roles. */
            { id: "qyjg9krh", defaultMessage: "Add analytics, a tag manager, ad tracking or a chat widget. Nothing loads until {publisher, select, you {you publish} other {an editor or owner publishes}}." },
            { publisher },
          )}
          mark="caret"
          actions={
            onAdd ? (
              <Button variant="secondary" icon="plus" onClick={onAdd}>
                {/* i18n: Scripts: button that opens the Add a script dialog (in the empty list). */ intl.formatMessage({ id: "ajo2pgsz", defaultMessage: "Add a script" })}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }
  return (
    <div className="kit-scripts" ref={scroller}>
      {list.map((_, index) => (
        <ScriptRow key={index} index={index} total={list.length} open={open.has(index)} warned={warned.has(index)} drag={drag} onToggle={toggle} onMove={move} onRemove={remove} />
      ))}
    </div>
  );
}

function ScriptsBody({ entry }: { entry: Entry }) {
  const intl = useIntl();
  const pages = useSite((s) => s.detail?.model.collections.find((collection) => collection.id === "pages")?.url ?? null);
  const publisher = useMay()("POST /api/sites/:siteId/publish") ? "you" : "other";
  useTopBar({
    crumbs: [{ label: /* i18n: Breadcrumb and window title of Scripts, the screen of the analytics, tags and widgets the site loads. */ intl.formatMessage({ id: "f0a5f1ug", defaultMessage: "Scripts" }) }],
    ...(entry.status === "modified"
      ? { tag: { label: /* i18n: Tag in the top bar beside Scripts: the scripts setup has changes not yet published. Short. */ intl.formatMessage({ id: "x0t1fsms", defaultMessage: "Edited" }), tone: "change" as const } }
      : entry.status === "added"
        ? { tag: { label: /* i18n: Tag in the top bar beside Scripts: the scripts setup file is new, not yet published. Short. */ intl.formatMessage({ id: "lj15pi4m", defaultMessage: "New" }), tone: "insert" as const } }
        : {}),
  });
  const config = useScriptsDoc();
  const edits = useEdits();
  const allowBuild = useAllowBuild();
  const buildByOthers = useBuildByOthers();
  // A script runs in every visitor's browser: adding one or turning one on takes the build-mode level and a site that
  // allows build mode, as a form's custom code does (site-kit/guard.ts). useAllowBuild asks both.
  const siteAllowsBuild = useSite((s) => s.detail?.model.ai.allowBuild ?? false);
  const mayTurnOn = allowBuild;
  const forget = useForgetScriptRefusals();
  // What the server refused about the scripts, said here: a switch or a new script has no field of its own to say it.
  const refused = useFormState((state) => state.refusals);
  const refusals = [...new Set(Object.entries(refused).filter(([key]) => key === "scripts" || key.startsWith("scripts.")).map(([, reason]) => reason))];
  const model = useSite((s) => s.detail?.model);
  const outside = useFormState((state) => state.outside);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  const warnings = useMemo(() => scriptWarnings(config), [config, intl]);
  const warned = useMemo(() => new Set(warnings.filter((warning) => warning.tone === "warning" && warning.id !== "no-consent").flatMap((warning) => warning.scripts)), [warnings]);
  const suggestions = useMemo(() => {
    const fromRules = config.scripts.flatMap((script) => [...(script.include ?? []), ...(script.exclude ?? [])]).map((pattern) => pattern.replace(/\*\*?/g, "example").replace(/\?/g, "x"));
    return [...new Set(["/", pages ? pages.replace("{slug}", "about") : "/about/", ...fromRules])].slice(0, 6);
  }, [config.scripts, pages]);
  const add = (script: ScriptEntry) => {
    const at = config.scripts.length;
    forget();
    edits.apply(insertOp(PATH, at, toJson(script)));
    setOpen(new Set([at]));
  };
  const trackingWithoutConsent = warnings.some((warning) => warning.id === "no-consent");

  return (
    <div className="app-screen kit-scripts-screen">
      <div className="app-screen__inner">
        <PageHeader
          // i18n: Heading of the Scripts screen.
          title={intl.formatMessage({ id: "elok51qm", defaultMessage: "Scripts" })}
          description={intl.formatMessage(
            /* i18n: Under the Scripts heading. Proof is the screen of changes waiting to be published. {publisher} is
               you for someone who may publish, other for a Contributor; editor and owner are roles. */
            { id: "pf15ni0x", defaultMessage: "Analytics, tags and widgets the site loads. Adding or changing one is powerful, so every change waits in Proof like any other until {publisher, select, you {you publish} other {an editor or owner publishes}}." },
            { publisher },
          )}
          actions={
            // While the list is empty, its own empty state offers this.
            config.scripts.length > 0 && mayTurnOn ? (
              <Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>
                {/* i18n: Scripts: button beside the heading that opens the Add a script dialog. */ intl.formatMessage({ id: "b167im5c", defaultMessage: "Add a script" })}
              </Button>
            ) : null
          }
        />
        <AskBox
          layout="line"
          needsBuild
          // i18n: Label of the box on Scripts that asks the assistant for a change.
          label={intl.formatMessage({ id: "bwhvqudo", defaultMessage: "Ask about scripts" })}
          // i18n: Put before a request to the assistant from Scripts, so it knows which file; shows in the chat as part of the person's message. {path} is the file's path in the site.
          context={intl.formatMessage({ id: "xzcxh0oz", defaultMessage: "About the scripts setup in {path}:" }, { path: entry.path })}
          examples={EXAMPLES.map((example) => intl.formatMessage(example))}
          // i18n: Placeholder of the box that asks the assistant to change the scripts. GA4 is Google Analytics 4; G-… is the start of its id.
          placeholder={intl.formatMessage({ id: "agte1fji", defaultMessage: "Add GA4 with ID G-… and only load it after consent" })}
        />
        {mayTurnOn ? null : (
          <p className="g-margin-note kit-note" role="status">
            <ProofMark kind="pilcrow" />
            <span>
              {!siteAllowsBuild
                ? /* i18n: Scripts: a note for everyone when the site's settings keep build mode off. Owner is a role;
                     “Allow build mode” is a switch on Site settings › Assistant (the screen and its section). */ intl.formatMessage({
                    id: "mabzyyk6",
                    defaultMessage:
                      "This site's settings keep build mode off, so nobody can add a script or turn one on: it runs in every visitor's browser. An owner can turn on “Allow build mode” in Site settings › Assistant. You can still turn one off, remove it, or change where it loads.",
                  })
                : /* i18n: Scripts: a note for a Contributor (whose role doesn't include build mode). Editor and owner are roles. */ intl.formatMessage({
                    id: "cz0zajwa",
                    defaultMessage: "An editor or owner can add a script or turn one on, because it runs in every visitor's browser. You can turn one off, remove it, or change where it loads.",
                  })}
            </span>
          </p>
        )}
        {refusals.map((reason) => (
          <p key={reason} className="g-margin-note kit-note kit-note--warning" role="alert">
            <ProofMark kind="bang" />
            <span>{reason}</span>
          </p>
        ))}
        <SetupLeftNotice step="layout" />
        <ConflictNotice fields={entry.fields} noun={fileNoun(model, entry.collection)} />
        <SaveErrorNotice />
        {outside ? (
          <p className="g-margin-note kit-note" role="status" key={outside.at}>
            <ProofMark kind="transpose" />
            <span>
              {outside.origin === "agent"
                ? /* i18n: Scripts: a note after the assistant changed the scripts setup. */ intl.formatMessage({ id: "rhyk85gb", defaultMessage: "The assistant changed the scripts. What it changed is marked for a moment." })
                : /* i18n: Scripts: a note after the scripts setup file changed outside the app (in a code editor, say). */ intl.formatMessage({
                    id: "v3ydsli3",
                    defaultMessage: "The scripts setup changed outside the app. This shows the latest version.",
                  })}
            </span>
          </p>
        ) : null}
        {warnings
          .filter((warning) => warning.id !== "no-consent")
          .map((warning) => (
            <p key={warning.id} className={warning.tone === "warning" ? "g-margin-note kit-note kit-note--warning" : "g-margin-note kit-note"} role="status">
              <ProofMark kind={warning.tone === "warning" ? "bang" : "pilcrow"} />
              <span>{warning.text}</span>
            </p>
          ))}
        <div className="kit-scripts-layout">
          <section className="kit-scripts-layout__main" aria-labelledby="installed-title">
            <h2 id="installed-title" className="app-section__title">
              {/* i18n: Scripts: heading of the list of the site's scripts. */ intl.formatMessage({ id: "zdyekbpv", defaultMessage: "Installed" })}
            </h2>
            <Installed open={open} setOpen={setOpen} onAdd={mayTurnOn ? () => setAdding(true) : null} warned={warned} mayTurnOn={mayTurnOn} />
          </section>
          <div className="kit-scripts-layout__side">
            <ConsentCard config={config} trackingWithoutConsent={trackingWithoutConsent} />
            <WhatLoadsWhere config={config} suggestions={suggestions} />
          </div>
        </div>
      </div>
      <AddScriptDialog open={adding} onClose={() => setAdding(false)} taken={config.scripts.map((script) => script.id)} allowBuild={allowBuild} buildByOthers={buildByOthers} onAdd={add} />
    </div>
  );
}

function Crumbs() {
  const intl = useIntl();
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of Scripts, the screen of the analytics, tags and widgets the site loads. */ intl.formatMessage({ id: "f0a5f1ug", defaultMessage: "Scripts" }) }] });
  return null;
}

/** /sites/:siteId/scripts — the third-party scripts the site loads, and how it asks for consent. */
export function ScriptsScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const detail = useSite((s) => s.detail);
  const file = detail && detail.id === siteId ? scriptsFile(detail.model) : null;
  const entry = useKitEntry(siteId, file?.path ?? null);

  let body;
  if (!detail || detail.id !== siteId || (file && entry.loading)) {
    body = (
      <div className="app-screen" aria-busy="true">
        <div className="app-screen__inner">
          <Skeleton width={120} height={12} />
          <Skeleton width={240} height={28} style={{ marginBlock: "var(--space-3) var(--space-6)" }} />
          <Skeleton lines={5} height={14} />
        </div>
      </div>
    );
  } else if (!file) {
    body = (
      <div className="app-screen">
        <div className="app-screen__inner">
          <PageHeader title={/* i18n: Heading of the Scripts screen. */ intl.formatMessage({ id: "elok51qm", defaultMessage: "Scripts" })} />
          <SetupState feature="scripts" />
        </div>
      </div>
    );
  } else if (!entry.data) {
    body = (
      <div className="app-screen app-screen--center">
        <ErrorState
          // i18n: Scripts: title of the error shown when the site's scripts setup file can't be read.
          title={intl.formatMessage({ id: "i1wlf4tq", defaultMessage: "Couldn’t open the scripts setup" })}
          error={entry.error}
          onRetry={() => void entry.refetch()}
        />
      </div>
    );
  } else {
    return (
      <KitFile key={entry.data.path} siteId={siteId} entry={entry.data} marksFor={scriptChangeMarks}>
        <div className="kit-screen">
          <ScriptsBody entry={entry.data} />
          <AssistantPanel siteId={siteId} entryPath={entry.data.path} />
        </div>
      </KitFile>
    );
  }
  return (
    <div className="kit-screen">
      <Crumbs />
      {body}
      <AssistantPanel siteId={siteId} />
    </div>
  );
}
