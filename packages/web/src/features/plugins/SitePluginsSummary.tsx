import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import { Skeleton, buttonClass } from "@/ui";
import "./plugins.css";
import { usePluginList } from "./usePlugins";

/** For Site settings: how many plugins are active for this site, how many it names, and the way to them. */
export function SitePluginsSummary({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const list = usePluginList(siteId);
  const plugins = list.data?.plugins ?? [];
  const active = plugins.filter((plugin) => plugin.active).length;
  const own = plugins.filter((plugin) => plugin.source === "site").length;
  const broken = plugins.filter((plugin) => plugin.problems.length > 0).length;

  return (
    <section className="app-settings__section" aria-labelledby="site-plugins-title">
      <header className="app-settings__section-head">
        <h2 className="app-section__title" id="site-plugins-title">
          {/* i18n: Heading of the Plugins section in Site settings. Glossary term (the Plugins screen). */ intl.formatMessage({ id: "zn70daq6", defaultMessage: "Plugins" })}
        </h2>
        <p className="app-settings__section-text">
          {/* i18n: Under the Plugins heading in Site settings. "The site itself names" means plugins listed in the site's own files. */ intl.formatMessage({ id: "w5qjsnub", defaultMessage: "What plugins add while this site is open, including any the site itself names." })}
        </p>
      </header>
      <div className="plg-summary">
        {list.loading ? (
          <Skeleton width={280} height={16} />
        ) : list.data ? (
          <p className="plg-summary__text">
            {intl.formatMessage(
              /* i18n: Plugins section of Site settings. {active} is how many plugins are switched on for
                 this site; {own} is how many of them the site's own files name. */
              { id: "ytb713n3", defaultMessage: "{active, plural, one {# plugin} other {# plugins}} active, {own, plural, =0 {none named by this site} other {# named by this site}}." },
              { active, own },
            )}
            {broken
              ? ` ${intl.formatMessage(
                  // i18n: Second sentence of the Plugins section of Site settings, when some plugins have problems. {count} is how many.
                  { id: "vt25kbgl", defaultMessage: "{count, plural, one {# plugin isn’t working.} other {# plugins aren’t working.}}" },
                  { count: broken },
                )}`
              : null}
          </p>
        ) : (
          <p className="plg-summary__text">{/* i18n: Plugins section of Site settings, when the list of plugins couldn't be loaded. */ intl.formatMessage({ id: "jz2cq6jv", defaultMessage: "The plugin list can’t be read right now." })}</p>
        )}
        <Link className={buttonClass("secondary", "sm")} to={`/plugins?site=${encodeURIComponent(siteId)}`}>
          {/* i18n: Link button in Site settings' Plugins section that opens the Plugins screen. */ intl.formatMessage({ id: "oc5evov6", defaultMessage: "See plugins" })}
        </Link>
      </div>
    </section>
  );
}
