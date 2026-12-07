import { useMemo, useState } from "react";
import { PRODUCT } from "@galley/core/brand";
import type { PluginInfo } from "@galley/core/types";
import { Badge, Button, EmptyState, Icon, Input, SegmentedControl, cx } from "@/ui";
import { COMMUNITY_SUBMIT_URL, DIRECTORY_CATEGORIES, DIRECTORY_PLUGINS, FILTER_ABOVE, installablePackage, type DirectoryCategory, type DirectoryPlugin } from "./directory";

export interface PluginDirectoryProps {
  installed: readonly PluginInfo[];
  onConfigureInstalled: (plugin: PluginInfo) => void;
  onInstallPackage: (packageName: string) => void;
  onCreateWithAi: (initialIdea?: string) => void;
}

function kindBadge(kind: DirectoryPlugin["kind"]) {
  if (kind === "official") return <Badge tone="neutral" mark={null}>Official</Badge>;
  if (kind === "blueprint") return <Badge tone="accent" mark={null}>AI Blueprint</Badge>;
  return <Badge tone="neutral" mark={null}>Community</Badge>;
}

/**
 * The plugin directory: official packages, community plugins, and blueprints
 * to build with AI. Search and categories show once it outgrows FILTER_ABOVE.
 */
export function PluginDirectory({ installed, onConfigureInstalled, onInstallPackage, onCreateWithAi }: PluginDirectoryProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<DirectoryCategory>("all");

  const installedByName = useMemo(() => new Map(installed.map((p) => [p.name, p])), [installed]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return DIRECTORY_PLUGINS.filter((entry) => {
      if (category !== "all" && entry.category !== category) return false;
      if (!needle) return true;
      const hay = `${entry.name} ${entry.tagline} ${entry.description} ${entry.capabilities.join(" ")} ${entry.author}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [query, category]);

  return (
    <div className="plg-dir">
      {DIRECTORY_PLUGINS.length > FILTER_ABOVE ? (
        <div className="plg-toolbar">
          <div className="plg-search">
            <Icon name="search" size={16} className="plg-search__icon" />
            <Input
              type="search"
              value={query}
              placeholder="Search plugins & AI blueprints…"
              aria-label="Search plugins and blueprints"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <SegmentedControl label="Filter by category" value={category} onChange={setCategory} options={DIRECTORY_CATEGORIES.map((cat) => ({ value: cat.id, label: cat.label }))} />
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching plugins yet."
          body={`Nothing in the directory matches “${query.trim()}”. You can generate a bespoke plugin for it in seconds with AI.`}
          actions={
            <Button variant="secondary" icon="chat" onClick={() => onCreateWithAi(query.trim())}>
              Build “{query.trim() || "custom plugin"}” with AI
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
                      <span>{entry.author}</span>
                      {installable ? (
                        <span className="g-mono plg-card__package">{installable}</span>
                      ) : entry.origin === "built-in" ? (
                        <span>Built in</span>
                      ) : entry.origin === "repository" ? (
                        <span>In Galley's repository</span>
                      ) : null}
                    </p>
                  </div>
                  {match ? <Badge tone="success">Installed</Badge> : kindBadge(entry.kind)}
                </header>

                <p className="plg-card__description">{entry.description}</p>

                <ul className="plg-chips" aria-label="Capabilities">
                  {entry.capabilities.map((cap) => (
                    <li key={cap} className="plg-chip-tag">
                      {cap}
                    </li>
                  ))}
                </ul>

                <footer className="plg-card__foot">
                  {entry.sourceUrl ? (
                    <a className="plg-dir-card__source" href={entry.sourceUrl} target="_blank" rel="noreferrer">
                      Source
                    </a>
                  ) : (
                    <span className="g-faint plg-card__setting-summary">Single-file .mjs recipe</span>
                  )}
                  {match ? (
                    <Button size="sm" variant="secondary" icon="settings" onClick={() => onConfigureInstalled(match)}>
                      {match.settings.length > 0 ? "Configure" : "Details"}
                    </Button>
                  ) : entry.kind === "blueprint" ? (
                    <Button size="sm" variant="secondary" icon="chat" onClick={() => onCreateWithAi(entry.aiIdea ?? entry.tagline)}>
                      Generate with AI
                    </Button>
                  ) : installable ? (
                    <Button size="sm" variant="secondary" icon="download" onClick={() => onInstallPackage(installable)}>
                      Install
                    </Button>
                  ) : entry.origin === "repository" && entry.sourceUrl ? (
                    <a className="g-btn g-btn--secondary g-btn--sm" href={entry.sourceUrl} target="_blank" rel="noreferrer">
                      View source
                    </a>
                  ) : entry.origin === "built-in" ? (
                    <span className="g-faint plg-card__setting-summary">Ships with {PRODUCT.name}</span>
                  ) : null}
                </footer>
              </article>
            );
          })}
        </div>
      )}

      <footer className="plg-dir__foot">
        <p className="g-hint">
          Built a plugin for Galley?{" "}
          <a className="plg-adds__link" href={COMMUNITY_SUBMIT_URL} target="_blank" rel="noreferrer">
            Submit it to the community directory
          </a>
          .
        </p>
      </footer>
    </div>
  );
}
