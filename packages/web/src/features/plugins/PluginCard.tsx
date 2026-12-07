import { useState } from "react";
import { useIntl } from "react-intl";
import type { PluginConflict, PluginInfo } from "@galley/core/types";
import { errorShape } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Icon, ProofMark, Tag, Toggle, cx } from "@/ui";
import { pluginIcon } from "./PluginDrawer";
import { setPluginEnabled } from "./usePlugins";
import { PLUGIN_WORDS, alwaysOnWords, conflictsOf, contributionLines, missingSettings, plainProblem, turnFailedTitle, turnedToast } from "./words";

export interface PluginCardProps {
  plugin: PluginInfo;
  conflicts: readonly PluginConflict[];
  linkSiteId: string | null;
  siteId?: string;
  /** The site these plugins were read for: a card that is on for it says "On for <name>". */
  onFor?: string;
  /** Opens the focused settings & details drawer for this plugin. */
  onInspect: (plugin: PluginInfo) => void;
}

const OPENROUTER_PLUGIN = "@galley/plugin-openrouter";

function visibleMissing(plugin: PluginInfo, managed: boolean) {
  const missing = missingSettings(plugin);

  return managed && plugin.name === OPENROUTER_PLUGIN ? missing.filter((setting) => setting.key !== "apiKey") : missing;
}

/**
 * Clean, scannable plugin card: identity, concise description, capability chips,
 * on/off switch, and a single Configure / Details button that opens the drawer.
 * Settings are never dumped inline onto the grid.
 */
export function PluginCard({ plugin, conflicts, linkSiteId, siteId, onFor, onInspect }: PluginCardProps) {
  const intl = useIntl();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const { managed } = useManagedAi();
  const [busy, setBusy] = useState(false);

  const lines = contributionLines(plugin.contributes, linkSiteId, { listNames: false });
  const { lost } = conflictsOf(plugin.name, conflicts);
  const missing = visibleMissing(plugin, managed);
  const hasSettings = plugin.settings.length > 0;
  const hasProblems = plugin.problems.length > 0;
  const needsSetup = plugin.enabled && missing.length > 0;
  const titleId = `plugin-${plugin.name.replace(/[^a-z0-9]+/gi, "-")}`;

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    try {
      const info = await setPluginEnabled(plugin, enabled, siteId);
      notify({ tone: "neutral", ...turnedToast(info, enabled, "details") });
    } catch (caught) {
      notify({ tone: "danger", title: turnFailedTitle(plugin.displayName, enabled), body: errorShape(caught).message, detail: errorShape(caught).detail });
    } finally {
      setBusy(false);
    }
  };

  const visibleChips = lines.slice(0, 3);
  const extraCount = lines.length - visibleChips.length;
  const firstProblem = hasProblems ? plainProblem(plugin.problems[0]!, plugin).plain : null;

  return (
    <article className={cx("plg-card", !plugin.active && "plg-card--inactive", hasProblems && "plg-card--problem")} aria-labelledby={titleId}>
      <header className="plg-card__head">
        <span className="plg-icon" aria-hidden="true">
          <Icon name={pluginIcon(plugin)} size={18} />
        </span>
        <div className="plg-card__titles">
          <div className="plg-card__title-row">
            <h3 className="plg-card__name" id={titleId}>
              <button type="button" className="plg-card__title-btn" onClick={() => onInspect(plugin)}>
                {plugin.displayName}
              </button>
            </h3>
            {hasProblems && !plugin.active ? <Badge tone="danger">{intl.formatMessage(PLUGIN_WORDS.notWorking)}</Badge> : null}
            {!hasProblems && needsSetup ? <Badge tone="warning">{intl.formatMessage(PLUGIN_WORDS.needsSetup)}</Badge> : null}
            {/* "Always on" already says it for a plugin that can't be turned off. */}
            {onFor && plugin.active && plugin.canDisable && !hasProblems && !needsSetup ? (
              <Tag>{/* i18n: Tag beside a plugin's name on its card: it is on for the site the Plugins screen shows. {site} is the site's name, like "Lind Studio". */ intl.formatMessage({ id: "t8a8020d", defaultMessage: "On for {site}" }, { site: onFor })}</Tag>
            ) : null}
          </div>
          <p className="plg-card__meta">
            <span>
              {intl.formatMessage(
                /* i18n: Short origin pill under a plugin's name on its card. builtin: it comes with the app; site: the
                   site's own settings file names it; server: added with a command on the server of a hosted editor;
                   other: added with a command on this computer (Glossary: Installed). Keep it short. */
                { id: "v66on4v1", defaultMessage: "{origin, select, builtin {Built-in} site {This site} server {Server} other {Installed}}" },
                { origin: plugin.source === "user" ? (hosted ? "server" : "installed") : plugin.source },
              )}
            </span>
            {plugin.version ? <span className="g-mono">{intl.formatMessage(PLUGIN_WORDS.version, { version: plugin.version })}</span> : null}
            {lost.length > 0 ? (
              <span className="plg-card__conflict">{/* i18n: Under a plugin's name on its card: another plugin adds the same thing, and that one is used instead. Keep it short. */ intl.formatMessage({ id: "n8tq0m23", defaultMessage: "Overridden" })}</span>
            ) : null}
          </p>
        </div>
        {plugin.canDisable ? (
          <span className="plg-card__switch">
            <Toggle checked={plugin.enabled} disabled={busy} onChange={(checked) => void toggle(checked)} aria-label={intl.formatMessage(PLUGIN_WORDS.use, { plugin: plugin.displayName })} />
          </span>
        ) : (
          <span className="plg-card__always g-faint" title={alwaysOnWords(plugin.source, hosted)}>
            {intl.formatMessage(PLUGIN_WORDS.alwaysOn)}
          </span>
        )}
      </header>

      {plugin.description ? <p className="plg-card__description">{plugin.description}</p> : null}

      {firstProblem ? (
        <p className="plg-card__alert plg-card__alert--danger" role="status">
          <ProofMark kind="bang" />
          <span>{firstProblem}</span>
        </p>
      ) : null}

      {visibleChips.length > 0 ? (
        <ul
          className="plg-chips"
          aria-label={
            plugin.active
              ? intl.formatMessage(PLUGIN_WORDS.capabilities)
              : /* i18n: Screen-reader label of the list of what a plugin adds, on the card of one that is switched off or not working. */ intl.formatMessage({ id: "lqvmupne", defaultMessage: "Capabilities when enabled" })
          }
        >
          {visibleChips.map((line) => (
            <li key={line.kind} className="plg-chip-tag">
              {line.text}
            </li>
          ))}
          {extraCount > 0 ? (
            <li className="plg-chip-tag plg-chip-tag--more">{/* i18n: Last chip on a plugin's card, when it adds more kinds of things than the card shows. {count} is how many more. Keep it short. */ intl.formatMessage({ id: "c5bjtmwv", defaultMessage: "{count, plural, other {+# more}}" }, { count: extraCount })}</li>
          ) : null}
        </ul>
      ) : null}

      <footer className="plg-card__foot">
        <span className="plg-card__setting-summary g-faint">
          {hasSettings
            ? /* i18n: At the foot of a plugin's card: how many settings it has. Keep it short. */ intl.formatMessage({ id: "xqyc15wy", defaultMessage: "{count, plural, one {# setting} other {# settings}}" }, { count: plugin.settings.length })
            : plugin.name}
        </span>
        <Button size="sm" variant={needsSetup || hasProblems ? "secondary" : "quiet"} icon={hasSettings ? "settings" : undefined} onClick={() => onInspect(plugin)}>
          {intl.formatMessage(
            /* i18n: Button at the foot of a plugin's card that opens its details. inspect: it has a problem; setUp: a
               setting it needs is missing; configure: it has settings; other: it has none. Keep it short. */
            { id: "aq8cp64h", defaultMessage: "{action, select, inspect {Inspect} setUp {Set up} configure {Configure} other {Details}}" },
            { action: hasProblems ? "inspect" : needsSetup ? "setUp" : hasSettings ? "configure" : "details" },
          )}
        </Button>
      </footer>
    </article>
  );
}
