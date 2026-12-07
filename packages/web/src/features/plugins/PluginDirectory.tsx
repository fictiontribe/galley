import { useMemo, useState } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { PRODUCT } from "@galley/core/brand";
import type { PluginInfo } from "@galley/core/types";
import { message } from "@/lib/intl";
import { Badge, Button, EmptyState, Icon, Input, SegmentedControl, cx } from "@/ui";
import { COMMUNITY_SUBMIT_URL, DIRECTORY_CATEGORIES, DIRECTORY_PLUGINS, FILTER_ABOVE, installablePackage, type DirectoryCategory, type DirectoryPlugin } from "./directory";
import { PLUGIN_WORDS } from "./words";

export interface PluginDirectoryProps {
  installed: readonly PluginInfo[];
  onConfigureInstalled: (plugin: PluginInfo) => void;
  onInstallPackage: (packageName: string) => void;
  onCreateWithAi: (initialIdea?: string) => void;
}

/* i18n: On a blueprint's card in the Plugins screen's Directory, as its badge and where a plugin's author would be: a
   ready idea for a plugin that AI writes for you. Keep it short. */
const AI_BLUEPRINT = message({ id: "ikt3tj5x", defaultMessage: "AI Blueprint" });

/** Who made an entry: its author's name, or, for a blueprint, that AI writes it. */
function authorOf(entry: DirectoryPlugin, intl: IntlShape): string | undefined {
  return entry.kind === "blueprint" ? intl.formatMessage(AI_BLUEPRINT) : entry.author;
}

function kindBadge(kind: DirectoryPlugin["kind"], intl: IntlShape) {
  if (kind === "official") {
    return <Badge tone="neutral" mark={null}>{/* i18n: Badge on a plugin's card in the Plugins screen's Directory: made by the Galley project. Keep it short. */ intl.formatMessage({ id: "ktsmrb31", defaultMessage: "Official" })}</Badge>;
  }
  if (kind === "blueprint") return <Badge tone="accent" mark={null}>{intl.formatMessage(AI_BLUEPRINT)}</Badge>;
  return <Badge tone="neutral" mark={null}>{/* i18n: Badge on a plugin's card in the Plugins screen's Directory: made by someone outside the Galley project. Keep it short. */ intl.formatMessage({ id: "vle56itt", defaultMessage: "Community" })}</Badge>;
}

/**
 * The plugin directory: official packages, community plugins, and blueprints
 * to build with AI. Search and categories show once it outgrows FILTER_ABOVE.
 */
export function PluginDirectory({ installed, onConfigureInstalled, onInstallPackage, onCreateWithAi }: PluginDirectoryProps) {
  const intl = useIntl();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<DirectoryCategory>("all");

  const installedByName = useMemo(() => new Map(installed.map((p) => [p.name, p])), [installed]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return DIRECTORY_PLUGINS.filter((entry) => {
      if (category !== "all" && entry.category !== category) return false;
      if (!needle) return true;
      const words = [entry.name, intl.formatMessage(entry.tagline), intl.formatMessage(entry.description), ...entry.capabilities.map((capability) => intl.formatMessage(capability)), authorOf(entry, intl)];
      return words.join(" ").toLowerCase().includes(needle);
    });
  }, [query, category, intl]);

  return (
    <div className="plg-dir">
      {DIRECTORY_PLUGINS.length > FILTER_ABOVE ? (
        <div className="plg-toolbar">
          <div className="plg-search">
            <Icon name="search" size={16} className="plg-search__icon" />
            <Input
              type="search"
              value={query}
              // i18n: Placeholder of the search box in the Plugins screen's Directory. A blueprint is a ready idea for a plugin that AI writes.
              placeholder={intl.formatMessage({ id: "l7jn3ffa", defaultMessage: "Search plugins & AI blueprints…" })}
              // i18n: Screen-reader label of the search box in the Plugins screen's Directory.
              aria-label={intl.formatMessage({ id: "kf6hpaw2", defaultMessage: "Search plugins and blueprints" })}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <SegmentedControl
            // i18n: Screen-reader label of the category filter in the Plugins screen's Directory.
            label={intl.formatMessage({ id: "s4mrh5ki", defaultMessage: "Filter by category" })}
            value={category}
            onChange={setCategory}
            options={DIRECTORY_CATEGORIES.map((cat) => ({ value: cat.id, label: intl.formatMessage(cat.label) }))}
          />
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          // i18n: Title when nothing in the Plugins screen's Directory matches the search.
          title={intl.formatMessage({ id: "x82dwy0d", defaultMessage: "No matching plugins yet." })}
          body={intl.formatMessage(
            // i18n: Under "No matching plugins yet." in the Plugins screen's Directory. {query} is what the person searched for.
            { id: "p26pk3w7", defaultMessage: "Nothing in the directory matches “{query}”. You can generate a bespoke plugin for it in seconds with AI." },
            { query: query.trim() },
          )}
          actions={
            <Button variant="secondary" icon="chat" onClick={() => onCreateWithAi(query.trim())}>
              {query.trim()
                ? /* i18n: Button when nothing in the Plugins screen's Directory matches the search: opens Create a plugin with AI with the search filled in. {query} is what the person searched for. */ intl.formatMessage({ id: "kbupid7v", defaultMessage: "Build “{query}” with AI" }, { query: query.trim() })
                : /* i18n: Button when nothing in the Plugins screen's Directory matches: opens Create a plugin with AI. */ intl.formatMessage({ id: "v71v3nvh", defaultMessage: "Build “custom plugin” with AI" })}
            </Button>
          }
        />
      ) : (
        <div className="plg-grid">
          {filtered.map((entry) => {
            const match = entry.packageName ? installedByName.get(entry.packageName) : undefined;
            // Install is offered only for a package Fiction Tribe publishes (INSTALLABLE_PACKAGES), never for a name
            // npm doesn't have from us: whoever registered it would have their code installed by the button.
            const installable = installablePackage(entry);
            return (
              <article key={entry.id} className={cx("plg-card plg-dir-card", entry.kind === "blueprint" && "plg-dir-card--blueprint")}>
                <header className="plg-card__head">
                  <span className="plg-icon" aria-hidden="true">
                    <Icon name={entry.icon} size={18} />
                  </span>
                  <div className="plg-card__titles">
                    <div className="plg-card__title-row">
                      <h3 className="plg-card__name">{entry.name}</h3>
                    </div>
                    <p className="plg-card__meta">
                      <span>{authorOf(entry, intl)}</span>
                      {installable ? (
                        <span className="g-mono plg-card__package">{installable}</span>
                      ) : entry.origin === "built-in" ? (
                        <span>{/* i18n: On a plugin's card in the Plugins screen's Directory: it comes with the app, nothing to install. Keep it short. */ intl.formatMessage({ id: "iaun31px", defaultMessage: "Built in" })}</span>
                      ) : entry.origin === "repository" ? (
                        <span>{/* i18n: On a plugin's card in the Plugins screen's Directory: its code is in the Galley project's public repository, to read or copy. */ intl.formatMessage({ id: "cfx75d67", defaultMessage: "In Galley's repository" })}</span>
                      ) : null}
                    </p>
                  </div>
                  {match ? (
                    <Badge tone="success">{/* i18n: Badge on a plugin's card in the Plugins screen's Directory: this app already has it. Glossary: Installed. Keep it short. */ intl.formatMessage({ id: "rojmliv9", defaultMessage: "Installed" })}</Badge>
                  ) : (
                    kindBadge(entry.kind, intl)
                  )}
                </header>

                <p className="plg-card__description">{intl.formatMessage(entry.description)}</p>

                <ul className="plg-chips" aria-label={intl.formatMessage(PLUGIN_WORDS.capabilities)}>
                  {entry.capabilities.map((capability) => {
                    const text = intl.formatMessage(capability);
                    return (
                      <li key={text} className="plg-chip-tag">
                        {text}
                      </li>
                    );
                  })}
                </ul>

                <footer className="plg-card__foot">
                  {entry.sourceUrl ? (
                    <a className="plg-dir-card__source" href={entry.sourceUrl} target="_blank" rel="noreferrer">
                      {/* i18n: Link on a plugin's card in the Plugins screen's Directory to its source code. Keep it short. */ intl.formatMessage({ id: "uof4zy01", defaultMessage: "Source" })}
                    </a>
                  ) : (
                    <span className="g-faint plg-card__setting-summary">
                      {/* i18n: On a blueprint's card in the Plugins screen's Directory: what AI makes from it, one .mjs file (a JavaScript file). */ intl.formatMessage({ id: "a3yeqwxp", defaultMessage: "Single-file .mjs recipe" })}
                    </span>
                  )}
                  {match ? (
                    <Button size="sm" variant="secondary" icon="settings" onClick={() => onConfigureInstalled(match)}>
                      {match.settings.length > 0
                        ? /* i18n: Button on an installed plugin's card in the Plugins screen's Directory: opens its settings. Keep it short. */ intl.formatMessage({ id: "jpt6d83o", defaultMessage: "Configure" })
                        : /* i18n: Button on an installed plugin's card in the Plugins screen's Directory, for one without settings: opens its details. Keep it short. */ intl.formatMessage({ id: "vg93kcb5", defaultMessage: "Details" })}
                    </Button>
                  ) : entry.kind === "blueprint" ? (
                    <Button size="sm" variant="secondary" icon="chat" onClick={() => onCreateWithAi(intl.formatMessage(entry.aiIdea ?? entry.tagline))}>
                      {/* i18n: Button on a blueprint's card in the Plugins screen's Directory: opens Create a plugin with AI with the blueprint's idea filled in. Keep it short. */ intl.formatMessage({ id: "v9mzh4ni", defaultMessage: "Generate with AI" })}
                    </Button>
                  ) : installable ? (
                    <Button size="sm" variant="secondary" icon="download" onClick={() => onInstallPackage(installable)}>
                      {/* i18n: Button on a plugin's card in the Plugins screen's Directory: shows the command that installs it. Glossary: Install. Keep it short. */ intl.formatMessage({ id: "i4evu2wa", defaultMessage: "Install" })}
                    </Button>
                  ) : entry.origin === "repository" && entry.sourceUrl ? (
                    <a className="g-btn g-btn--secondary g-btn--sm" href={entry.sourceUrl} target="_blank" rel="noreferrer">
                      {/* i18n: Button-style link on a plugin's card in the Plugins screen's Directory: opens its code in the Galley repository. Keep it short. */ intl.formatMessage({ id: "cbn0qk01", defaultMessage: "View source" })}
                    </a>
                  ) : entry.origin === "built-in" ? (
                    <span className="g-faint plg-card__setting-summary">
                      {/* i18n: On a plugin's card in the Plugins screen's Directory, for one that comes with the app. {product} is the app's name, like "Galley". */ intl.formatMessage({ id: "ss256e4z", defaultMessage: "Ships with {product}" }, { product: PRODUCT.name })}
                    </span>
                  ) : null}
                </footer>
              </article>
            );
          })}
        </div>
      )}

      <footer className="plg-dir__foot">
        <p className="g-hint">
          {intl.formatMessage(
            // i18n: At the foot of the Plugins screen's Directory. <link> opens a GitHub discussion where people suggest their plugin for the directory.
            { id: "dl0kk8vm", defaultMessage: "Built a plugin for Galley? <link>Submit it to the community directory</link>." },
            {
              link: (chunks) => (
                <a className="plg-adds__link" href={COMMUNITY_SUBMIT_URL} target="_blank" rel="noreferrer">
                  {chunks}
                </a>
              ),
            },
          )}
        </p>
      </footer>
    </div>
  );
}
