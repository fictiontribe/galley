import { useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { PluginConflict, PluginInfo } from "@galley/core/types";
import { errorShape } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { message } from "@/lib/intl";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Dialog, Icon, ProofMark, Toggle, type IconName } from "@/ui";
import { PluginSettings } from "./PluginSettings";
import { setPluginEnabled } from "./usePlugins";
import { PLUGIN_WORDS, addsAnything, conflictSentence, conflictsOf, contributionLines, missingSettings, plainProblem, sourceWords, turnFailedTitle, turnedToast } from "./words";

export function pluginIcon(plugin: Pick<PluginInfo, "name" | "contributes">): IconName {
  const c = plugin.contributes;
  if (c.imageProviders.length || c.videoProviders.length) return "image";
  if (c.dataSources?.length) return "data";
  if (c.formProviders.length) return "form";
  if (c.scriptIntegrations.length) return "scripts";
  if (c.importers.length) return "upload";
  if (c.tools.length) return "chat";
  if (c.deployTargets.length) return "globe";
  if (c.hooks.length) return "proof";
  return "plugin";
}

// i18n: Disclosure in a plugin's details that shows its package name, version, warnings and recent log.
const TECHNICAL_DETAILS = message({ id: "vqabfskd", defaultMessage: "Technical details" });

// i18n: Heading and screen-reader label of the settings section in a plugin's details.
const SETTINGS = message({ id: "dc0h2f67", defaultMessage: "Settings" });

export interface PluginDrawerProps {
  plugin: PluginInfo | null;
  conflicts: readonly PluginConflict[];
  nameOf: (name: string) => string;
  linkSiteId: string | null;
  siteId?: string;
  onClose: () => void;
}

/** Focused configuration & details dialog so plugin cards stay calm and uncluttered. */
export function PluginDrawer({ plugin, conflicts, nameOf, linkSiteId, siteId, onClose }: PluginDrawerProps) {
  const intl = useIntl();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const { managed } = useManagedAi();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!plugin) return null;

  const lines = contributionLines(plugin.contributes, linkSiteId);
  const { lost, won } = conflictsOf(plugin.name, conflicts);
  const missing = missingSettings(plugin, managed);
  const problemItems = plugin.problems.map((problem) => plainProblem(problem, plugin));
  // Shown and copied as they are, for a bug report: the warnings and the log are the engine's own English.
  const technical = [
    // i18n-ignore: technical details
    `Package: ${plugin.name}`,
    // i18n-ignore: technical details
    plugin.version ? `Version: ${plugin.version}` : null,
    // i18n-ignore: technical details
    plugin.location ? `From: ${plugin.location}` : null,
    // i18n-ignore: technical details
    ...plugin.warnings.map((warning) => `Note: ${warning}`),
    // i18n-ignore: technical details
    ...(plugin.log.length ? ["Recent log:", ...plugin.log.map((line) => `  ${line}`)] : []),
  ].filter((line): line is string => line !== null);
  const problemDetail = [...problemItems.map((item) => item.detail).filter(Boolean), ...technical].join("\n");

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    try {
      const info = await setPluginEnabled(plugin, enabled, siteId);
      notify({ tone: "neutral", ...turnedToast(info, enabled, "below") });
    } catch (caught) {
      notify({ tone: "danger", title: turnFailedTitle(plugin.displayName, enabled), body: errorShape(caught).message, detail: errorShape(caught).detail });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="plg-drawer__title">
          <span className="plg-icon plg-icon--lg" aria-hidden="true">
            <Icon name={pluginIcon(plugin)} size={20} />
          </span>
          <span>{plugin.displayName}</span>
        </span>
      }
      description={plugin.description}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {/* i18n: Button that closes a plugin's details. */ intl.formatMessage({ id: "yt47yozl", defaultMessage: "Done" })}
        </Button>
      }
    >
      <div className="plg-drawer">
        <div className="plg-drawer__bar">
          <div className="plg-drawer__meta">
            <span>{sourceWords(plugin.source, hosted)}</span>
            {plugin.version ? <span className="g-mono">{intl.formatMessage(PLUGIN_WORDS.version, { version: plugin.version })}</span> : null}
            {plugin.displayName !== plugin.name ? <span className="g-mono plg-card__package">{plugin.name}</span> : null}
          </div>
          <div className="plg-drawer__state">
            {plugin.problems.length > 0 && !plugin.active ? <Badge tone="danger">{intl.formatMessage(PLUGIN_WORDS.notWorking)}</Badge> : null}
            {plugin.enabled && missing.length > 0 ? <Badge tone="warning">{intl.formatMessage(PLUGIN_WORDS.needsSetup)}</Badge> : null}
            {plugin.canDisable ? (
              <Toggle checked={plugin.enabled} disabled={busy} onChange={(checked) => void toggle(checked)} aria-label={intl.formatMessage(PLUGIN_WORDS.use, { plugin: plugin.displayName })} />
            ) : (
              <span className="plg-card__always g-faint">{intl.formatMessage(PLUGIN_WORDS.alwaysOn)}</span>
            )}
          </div>
        </div>

        {problemItems.length > 0 ? (
          <div className="plg-problem" role="status">
            <ProofMark kind="bang" className="plg-problem__mark" />
            <div className="plg-problem__main">
              {problemItems.map((item, index) => (
                <p key={index} className="plg-problem__text">
                  {item.plain}
                </p>
              ))}
              {problemDetail ? (
                <details className="app-details">
                  <summary>{intl.formatMessage(TECHNICAL_DETAILS)}</summary>
                  <pre className="app-error__detail">{problemDetail}</pre>
                  <Button size="sm" variant="quiet" icon="copy" onClick={() => void navigator.clipboard?.writeText(problemDetail).then(() => setCopied(true))}>
                    {copied
                      ? /* i18n: The Copy details button in a plugin's details, after it copied them. Keep it short. */ intl.formatMessage({ id: "i2202mll", defaultMessage: "Copied" })
                      : /* i18n: Button under a plugin's technical details: copies them, for a bug report. Keep it short. */ intl.formatMessage({ id: "cpq6yje9", defaultMessage: "Copy details" })}
                  </Button>
                </details>
              ) : null}
            </div>
          </div>
        ) : null}

        {lost.length > 0 || won.length > 0 ? (
          <ul className="plg-notes">
            {lost.map((conflict) => (
              <li key={`${conflict.kind}-${conflict.id}`}>
                <ProofMark kind="transpose" tone="change" /> {conflictSentence(conflict, nameOf)}
              </li>
            ))}
            {won.map((conflict) => (
              <li key={`${conflict.kind}-${conflict.id}`}>
                <ProofMark kind="reg" /> {conflictSentence(conflict, nameOf)}
              </li>
            ))}
          </ul>
        ) : null}

        {plugin.settings.length > 0 ? (
          <section className="plg-drawer__section" aria-label={intl.formatMessage(SETTINGS)}>
            <h3 className="g-eyebrow">{intl.formatMessage(SETTINGS)}</h3>
            <PluginSettings plugin={plugin} siteId={siteId} />
          </section>
        ) : null}

        {lines.length > 0 ? (
          <section className="plg-drawer__section" aria-label={intl.formatMessage(PLUGIN_WORDS.capabilities)}>
            <h3 className="g-eyebrow">
              {plugin.active
                ? /* i18n: Heading in a plugin's details, over the list of what it adds. Galley is the app's name. */ intl.formatMessage({ id: "i8hwrvwf", defaultMessage: "Adds to Galley" })
                : /* i18n: Heading in the details of a plugin that is switched off or not working, over the list of what it adds once it works. */ intl.formatMessage({ id: "nmvdhokq", defaultMessage: "Would add" })}
            </h3>
            <ul className="plg-adds__list">
              {lines.map((line) => (
                <li key={line.kind} className="plg-adds__item">
                  {line.to && plugin.active ? (
                    <Link
                      className="plg-adds__link"
                      to={line.to}
                      onClick={onClose}
                      title={
                        line.where
                          ? /* i18n: Tooltip on a line in a plugin's details that links to where it shows up. {place} is a screen, like "App settings › Images" or "the assistant". */ intl.formatMessage({ id: "t7llaaaw", defaultMessage: "Shows up in {place}" }, { place: line.where })
                          : undefined
                      }
                    >
                      {intl.formatMessage(
                        /* i18n: A line in a plugin's details that links to where it shows up; the part in <sr> is
                           read only by screen readers. {line} is what it adds, like "2 image generators: OpenRouter
                           and Pictures"; {place} is a screen, like "App settings › Images" or "the assistant". */
                        { id: "ls6aly1d", defaultMessage: "{line}<sr>, shows up in {place}</sr>" },
                        { line: line.text, place: line.where, sr: (chunks) => <span className="g-sr">{chunks}</span> },
                      )}
                    </Link>
                  ) : (
                    <span>{line.text}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : !addsAnything(plugin.contributes) && plugin.problems.length === 0 ? (
          <p className="g-hint">{/* i18n: In a plugin's details, when it adds nothing (no generators, scripts, tools…). */ intl.formatMessage({ id: "q15fa3y6", defaultMessage: "This plugin doesn’t declare any contributions yet." })}</p>
        ) : null}

        {problemItems.length === 0 && technical.length > 0 ? (
          <details className="app-details plg-card__tech">
            <summary>{intl.formatMessage(TECHNICAL_DETAILS)}</summary>
            <pre className="app-error__detail">{technical.join("\n")}</pre>
          </details>
        ) : null}
      </div>
    </Dialog>
  );
}
