import { useEffect, useMemo, useState } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { JsonValue } from "@galley/core/types";
import type { ScriptEntry, ScriptIntegrationInfo } from "@galley/core/kit";
import { useParams } from "react-router-dom";
import { BUILTIN_PLUGIN, hasSnippet, pluginScriptEntry, useSiteCatalog, type CatalogScript } from "@/features/plugins/catalog";
import { Button, Dialog, Field, Icon, Input, SegmentedControl, Textarea, cx } from "@/ui";
import { settingProblem } from "@/features/forms/logic/settings";
import { CATEGORY_WORDS, CONSENT_WORDS, LOAD_WORDS, PLACEMENT_WORDS, defaultLoad, newScript } from "./logic/entries";

export interface AddScriptDialogProps {
  open: boolean;
  onClose: () => void;
  taken: readonly string[];
  allowBuild: boolean;
  /** The site allows code in the page, but this person's role doesn't include it. */
  buildByOthers?: boolean;
  onAdd: (entry: ScriptEntry) => void;
}

function matches(intl: IntlShape, integration: ScriptIntegrationInfo, query: string): boolean {
  const text = `${integration.name} ${integration.description} ${intl.formatMessage(CATEGORY_WORDS[integration.category])}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

/** "Add a script": the catalogue by category, then only the settings the chosen one needs. */
export function AddScriptDialog({ open, onClose, taken, allowBuild, buildByOthers = false, onAdd }: AddScriptDialogProps) {
  const intl = useIntl();
  const [query, setQuery] = useState("");
  // The catalogue of everything active for the site: the built-in kinds and those plugins add.
  const { siteId = "" } = useParams();
  const catalog = useSiteCatalog(siteId);
  const [chosen, setChosen] = useState<ScriptIntegrationInfo | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [customWay, setCustomWay] = useState<"src" | "inline">("src");
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setChosen(null);
    setValues({});
    setCustomWay("src");
    setTried(false);
  }, [open]);

  const groups = useMemo(() => {
    const found: CatalogScript[] = catalog.scriptIntegrations.filter((integration) => matches(intl, integration, query));
    const order = Object.keys(CATEGORY_WORDS) as Array<ScriptIntegrationInfo["category"]>;
    return order.map((category) => ({ category, items: found.filter((integration) => integration.category === category) })).filter((group) => group.items.length > 0);
  }, [intl, query, catalog.scriptIntegrations]);

  const custom = chosen?.kind === "custom";
  const specs = (chosen?.settings ?? []).filter((spec) => !custom || spec.key === customWay);
  const problems = Object.fromEntries(
    specs.map((spec) => [spec.key, settingProblem(custom ? { ...spec, required: true } : spec, values[spec.key])] as const).filter(([, problem]) => problem),
  ) as Record<string, string>;
  const ready = chosen !== null && Object.keys(problems).length === 0;

  const add = () => {
    setTried(true);
    if (!chosen || !ready) return;
    const settings: { [key: string]: JsonValue } = {};
    for (const spec of specs) if (values[spec.key]?.trim()) settings[spec.key] = values[spec.key] ?? "";
    const entry = newScript(chosen, settings, taken);
    // A plugin's kind isn't one the site's runtime writes: its filled-in snippet goes in as a custom script.
    onAdd(hasSnippet(chosen) ? pluginScriptEntry(entry, chosen, catalog.nameOf(chosen.plugin)) : entry);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        chosen
          ? /* i18n: Title of the Add a script dialog once a script is picked. {name} is the script's name (Google Analytics, Intercom). */ intl.formatMessage(
              { id: "nhcntdir", defaultMessage: "Add {name}" },
              { name: chosen.name },
            )
          : /* i18n: Title of the Add a script dialog. */ intl.formatMessage({ id: "qeoxg2g4", defaultMessage: "Add a script" })
      }
      description={chosen ? chosen.description : /* i18n: Under the title of the Add a script dialog, before a script is picked. */ intl.formatMessage({ id: "o1dn5oxq", defaultMessage: "Pick what to add. You’ll only be asked for what it needs." })}
      size="lg"
      footer={
        chosen ? (
          <>
            <Button variant="secondary" onClick={() => setChosen(null)}>
              {/* i18n: Add a script dialog: button back to the catalogue from the chosen script's settings. */ intl.formatMessage({ id: "j9j6oqgl", defaultMessage: "Back to the list" })}
            </Button>
            <Button variant="primary" onClick={add} disabled={tried && !ready}>
              {/* i18n: Add a script dialog: the button that adds the chosen script. {name} is its name (Google Analytics, Intercom). */ intl.formatMessage({ id: "scuyqry7", defaultMessage: "Add {name}" }, { name: chosen.name })}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Add a script dialog: closes it without adding anything. */ intl.formatMessage({ id: "g3ehnhnx", defaultMessage: "Not now" })}
          </Button>
        )
      }
    >
      {!chosen ? (
        <div className="kit-catalogue">
          <Input
            // i18n: Add a script dialog: screen reader label of the search box over the catalogue.
            aria-label={intl.formatMessage({ id: "uryz0nmi", defaultMessage: "Search scripts" })}
            // i18n: Add a script dialog: placeholder of the search box, with sample words to search for.
            placeholder={intl.formatMessage({ id: "m38cqo8z", defaultMessage: "Search — analytics, chat, ads…" })}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-autofocus
          />
          {groups.length === 0 ? (
            <p className="g-hint">
              {/* i18n: Add a script dialog: when no script matches the search. {query} is what the person typed. */ intl.formatMessage(
                { id: "xum6p75w", defaultMessage: "Nothing matches “{query}”. Try a shorter word, or add a custom script." },
                { query },
              )}
            </p>
          ) : null}
          {groups.map((group) => (
            <section key={group.category} className="kit-catalogue__group" aria-label={intl.formatMessage(CATEGORY_WORDS[group.category])}>
              <p className="g-eyebrow">{intl.formatMessage(CATEGORY_WORDS[group.category])}</p>
              <div className="kit-catalogue__items">
                {group.items.map((integration) => (
                  <button
                    key={integration.kind}
                    type="button"
                    className="kit-catalogue__item"
                    onClick={() => {
                      setChosen(integration);
                      setValues({});
                      setTried(false);
                    }}
                  >
                    <span className="kit-catalogue__text">
                      <span className="kit-catalogue__name">{integration.name}</span>
                      <span className="kit-catalogue__description">{integration.description}</span>
                      {integration.plugin !== BUILTIN_PLUGIN ? (
                        <span className="kit-catalogue__description">
                          {/* i18n: Add a script dialog: under a script a plugin adds. {plugin} is the plugin's name. */ intl.formatMessage(
                            { id: "i7e2t61l", defaultMessage: "From the plugin {plugin}" },
                            { plugin: catalog.nameOf(integration.plugin) },
                          )}
                        </span>
                      ) : null}
                    </span>
                    <Icon name="chevron-right" />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="kit-add">
          {custom ? (
            <Field
              // i18n: Add a script dialog, custom script: label of the choice between a script address and code written into the page.
              label={intl.formatMessage({ id: "ph651bkc", defaultMessage: "How it’s added" })}
              group
              hint={
                allowBuild
                  ? undefined
                  : buildByOthers
                    ? /* i18n: Add a script dialog, custom script: why Code is off, for a Contributor (whose role doesn't include build mode). Editor and owner are roles. No full stop in English. */ intl.formatMessage({
                        id: "z2egn8fu",
                        defaultMessage: "An editor or owner can write code into the page: it runs with full access to every page",
                      })
                    : /* i18n: Add a script dialog, custom script: why Code is off on a site whose settings keep build mode off. */ intl.formatMessage({
                        id: "xl4ff6pj",
                        defaultMessage: "Writing code into the page is only offered on sites where build mode is allowed, because it runs with full access to every page.",
                      })
              }
            >
              <SegmentedControl
                // i18n: Add a script dialog, custom script: label of the choice between a script address and code written into the page.
                label={intl.formatMessage({ id: "moruw9o3", defaultMessage: "How it’s added" })}
                options={[
                  { value: "src", label: /* i18n: Add a script dialog, custom script: load the script from its web address. Short (a segmented control). */ intl.formatMessage({ id: "hy7d2pjq", defaultMessage: "From an address" }) },
                  { value: "inline", label: /* i18n: Add a script dialog, custom script: write the script's code into the page. Short (a segmented control). */ intl.formatMessage({ id: "lxxckaos", defaultMessage: "Code" }), disabled: !allowBuild },
                ]}
                value={customWay}
                onChange={setCustomWay}
              />
            </Field>
          ) : null}
          {specs.map((spec) => {
            const problem = tried || values[spec.key] ? problems[spec.key] : undefined;
            return (
              <Field key={spec.key} label={spec.label} hint={problem ? undefined : (spec.help ?? (spec.placeholder ? /* i18n: Hint under a script's setting: a sample value. {sample} is the sample, such as G-XXXXXXX. */ intl.formatMessage({ id: "zti6p10r", defaultMessage: "Looks like {sample}" }, { sample: spec.placeholder }) : undefined))} error={problem}>
                {spec.key === "inline" ? (
                  <Textarea mono rows={6} maxRows={16} spellCheck={false} value={values[spec.key] ?? ""} onChange={(event) => setValues({ ...values, [spec.key]: event.target.value })} />
                ) : (
                  <Input mono spellCheck={false} placeholder={spec.placeholder} value={values[spec.key] ?? ""} onChange={(event) => setValues({ ...values, [spec.key]: event.target.value })} onKeyDown={(event) => event.key === "Enter" && add()} />
                )}
              </Field>
            );
          })}
          <div className={cx("kit-add__defaults")}>
            <p className="g-eyebrow">{/* i18n: Add a script dialog: heading over the choices made for a new script (when it loads, where, consent, pages). */ intl.formatMessage({ id: "r0gv5wdn", defaultMessage: "Already chosen for you" })}</p>
            <ul>
              <li>
                {intl.formatMessage(LOAD_WORDS[defaultLoad(chosen)].label)} — {intl.formatMessage(LOAD_WORDS[defaultLoad(chosen)].line)}
              </li>
              <li>
                {/* i18n: Add a script dialog: where in the page a new script goes, as a sentence. {placement} is one of “In the page head”, “At the start of the page”, “At the end of the page”. */ intl.formatMessage(
                  { id: "t1uz3v89", defaultMessage: "{placement}." },
                  { placement: intl.formatMessage(PLACEMENT_WORDS[chosen.defaultPlacement]) },
                )}
              </li>
              <li>
                {/* i18n: Add a script dialog: the consent a new script asks for. {category} is a consent category (Necessary, Analytics, Marketing, Preferences); {line} is the sentence explaining it. */ intl.formatMessage(
                  { id: "x4z1z64d", defaultMessage: "Consent: {category}. {line}" },
                  { category: intl.formatMessage(CONSENT_WORDS[chosen.defaultConsent].label), line: intl.formatMessage(CONSENT_WORDS[chosen.defaultConsent].line) },
                )}
              </li>
              <li>{/* i18n: Add a script dialog: where a new script loads. */ intl.formatMessage({ id: "y4xr6r8q", defaultMessage: "Every page. You can limit it to some pages once it’s added." })}</li>
            </ul>
          </div>
        </div>
      )}
    </Dialog>
  );
}
