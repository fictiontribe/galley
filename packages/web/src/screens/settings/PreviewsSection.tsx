import { useEffect, useState } from "react";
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
      notify({ tone: "danger", title: "Couldn’t save the preview limits", body: errorShape(caught).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="app-details app-settings__advanced" id="previews" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary id="previews-title">Previews</summary>
      <div className="app-settings__sections">
        <section className="app-settings__section" aria-labelledby="previews-title">
          <header className="app-settings__section-head">
            <p className="app-settings__section-text">
              Each site’s preview is its own dev server. With many sites open, the least recently used ones are stopped to keep this computer quick, and start again when you come back to them.
            </p>
          </header>
          <div className="app-settings__section-body sites-limits">
            <Field label="Running at once" aside={runningMark} hint="When one more starts, the one used longest ago stops">
              <Select
                value={String(limits.maxRunning)}
                disabled={saving}
                onChange={(value) => void save({ maxRunning: Number(value) }, runningSaved)}
                options={RUNNING.map((value) => ({ value: String(value), label: value === 1 ? "1 preview" : `${value} previews` }))}
              />
            </Field>
            <Field label="Stop an unused preview after" aside={idleMark} hint="Unused: no page viewed in it and no editor open on its site">
              <Select
                value={String(limits.idleMinutes)}
                disabled={saving}
                onChange={(value) => void save({ idleMinutes: Number(value) }, idleSaved)}
                options={IDLE.map((value) => ({ value: String(value), label: value < 60 ? `${value} minutes` : value === 60 ? "1 hour" : `${value / 60} hours` }))}
              />
            </Field>
          </div>
        </section>
      </div>
    </details>
  );
}
