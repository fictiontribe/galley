import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { useLocation } from "react-router-dom";
import type { Settings } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { setQueryData } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Field, Select } from "@/ui";
import { useSavedMark } from "./SavedMark";

const RUNNING = [1, 2, 3, 4, 5, 6, 8, 10, 12];
const IDLE = [5, 10, 20, 30, 45, 60, 120, 240];

/**
 * App settings › Previews: how many sites' previews may run at once, and when
 * an unused one is stopped. Each preview is the site's own dev server, so
 * with many sites open these keep the computer responsive. Set once, if at
 * all, so folded away.
 */
export function PreviewsSection({ settings }: { settings: Settings }) {
  const intl = useIntl();
  const limits = settings.previews;
  const [saving, setSaving] = useState(false);
  // Folded, unless a link (the side list's Previews) points here.
  const { hash } = useLocation();
  const [open, setOpen] = useState(hash === "#previews");
  useEffect(() => {
    if (hash === "#previews") setOpen(true);
  }, [hash]);
  const [runningMark, runningSaved] = useSavedMark();
  const [idleMark, idleSaved] = useSavedMark();
  if (!limits) return null;

  const save = async (patch: { maxRunning?: number; idleMinutes?: number }, saved: () => void) => {
    setSaving(true);
    try {
      setQueryData(keys.settings(), await api("PATCH /api/settings", { body: { previews: patch } }));
      saved();
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when a change in App settings › Previews (how many previews run at once, when an unused one stops) fails to save. Preview is a glossary term.
        title: intl.formatMessage({ id: "idnbaebz", defaultMessage: "Couldn’t save the preview limits" }),
        body: errorShape(caught).message,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="app-details app-settings__advanced" id="previews" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary id="previews-title">
        {/* i18n: Folded section of App settings, and its heading: how many sites' previews may run at once and when an unused one stops. Previews is a section name; preview is a glossary term. */ intl.formatMessage({ id: "kdi71x9o", defaultMessage: "Previews" })}
      </summary>
      <div className="app-settings__sections">
        <section className="app-settings__section" aria-labelledby="previews-title">
          <header className="app-settings__section-head">
            <p className="app-settings__section-text">
              {/* i18n: Under the Previews heading in App settings. A dev server is the program that runs a site on this computer while it's edited. */ intl.formatMessage({
                id: "rwzsihw9",
                defaultMessage:
                  "Each site’s preview is its own dev server. With many sites open, the least recently used ones are stopped to keep this computer quick, and start again when you come back to them.",
              })}
            </p>
          </header>
          <div className="app-settings__section-body sites-limits">
            <Field
              // i18n: App settings › Previews field: how many sites' previews may run at the same time. Keep it short.
              label={intl.formatMessage({ id: "bbx10kxv", defaultMessage: "Running at once" })}
              aside={runningMark}
              // i18n: Hint under the Running at once field in App settings › Previews.
              hint={intl.formatMessage({ id: "s2ljo91i", defaultMessage: "When one more starts, the one used longest ago stops" })}
            >
              <Select
                value={String(limits.maxRunning)}
                disabled={saving}
                onChange={(value) => void save({ maxRunning: Number(value) }, runningSaved)}
                options={RUNNING.map((value) => ({
                  value: String(value),
                  // i18n: Choice in the Running at once menu of App settings › Previews: how many previews may run at the same time. Keep it short.
                  label: intl.formatMessage({ id: "t43gg2q0", defaultMessage: "{count, plural, one {# preview} other {# previews}}" }, { count: value }),
                }))}
              />
            </Field>
            <Field
              // i18n: App settings › Previews field, followed by a menu of times (“20 minutes”, “1 hour”).
              label={intl.formatMessage({ id: "rmdqba9l", defaultMessage: "Stop an unused preview after" })}
              aside={idleMark}
              // i18n: Hint under the Stop an unused preview after field in App settings › Previews: what unused means. Editor here is the editing screen, not the Editor role.
              hint={intl.formatMessage({ id: "nmtyg55h", defaultMessage: "Unused: no page viewed in it and no editor open on its site" })}
            >
              <Select
                value={String(limits.idleMinutes)}
                disabled={saving}
                onChange={(value) => void save({ idleMinutes: Number(value) }, idleSaved)}
                options={IDLE.map((value) => ({
                  value: String(value),
                  label:
                    value < 60
                      ? /* i18n: Choice in the Stop an unused preview after menu of App settings › Previews: a number of minutes. Keep it short. */ intl.formatMessage(
                          { id: "iegyinpt", defaultMessage: "{count, plural, one {# minute} other {# minutes}}" },
                          { count: value },
                        )
                      : /* i18n: Choice in the Stop an unused preview after menu of App settings › Previews: a number of hours. Keep it short. */ intl.formatMessage(
                          { id: "mgo3pep3", defaultMessage: "{count, plural, one {# hour} other {# hours}}" },
                          { count: value / 60 },
                        ),
                }))}
              />
            </Field>
          </div>
        </section>
      </div>
    </details>
  );
}
