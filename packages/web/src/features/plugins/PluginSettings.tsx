import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { PluginInfo, PluginSettingInfo } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { message } from "@/lib/intl";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Field, Input, ProofMark, Select, Toggle } from "@/ui";
import { secretLine, settingProblem } from "./words";
import { applyPluginInfo } from "./usePlugins";

interface SettingProps {
  plugin: PluginInfo;
  setting: PluginSettingInfo;
  siteId?: string;
}

/** Saves some of a plugin's values; `null` removes one. The answer replaces the plugin in the list. */
async function save(plugin: PluginInfo, values: { [key: string]: string | null }, siteId?: string): Promise<PluginInfo> {
  const info = await api("PUT /api/plugins/settings", { body: { name: plugin.name, values, ...(siteId ? { siteId } : {}) } });
  applyPluginInfo(info);
  return info;
}

// i18n: Toast title after a plugin's setting is saved. {label} is the setting's name from the plugin, like "API key".
const SAVED = message({ id: "wy44hnf7", defaultMessage: "{label} saved" });

// i18n: Button that saves a plugin's setting. Keep it short.
const SAVE = message({ id: "uhrkbxbz", defaultMessage: "Save" });

// i18n: Screen-reader label of the Save button while a plugin's setting is being saved.
const SAVING = message({ id: "ummml42c", defaultMessage: "Saving" });

/** Code type for a value inside a message (`<mono>…</mono>`). */
const mono = (chunks: ReactNode[]) => <span className="g-mono">{chunks}</span>;

/** Supplied by the environment the app started in: shown, never editable. */
function EnvSetting({ setting }: { setting: PluginSettingInfo }) {
  const intl = useIntl();
  const place = useMeta((s) => s.meta?.mode === "hosted") ? "server" : "computer";
  return (
    <div className="plg-setting">
      <div className="plg-setting__row">
        <div className="plg-setting__text">
          <span className="g-label">{setting.label}</span>
          <span className="plg-setting__status">
            <ProofMark kind="reg" className="app-secret__ok" />
            <span>
              {setting.secret && setting.hint
                ? intl.formatMessage(
                    /* i18n: A plugin's secret setting (a key or token) whose value comes from the environment the app
                       was started in, never shown: only its last four characters. {hint} is those characters, like
                       "4f2a", in code type. server: the app runs on a server (a hosted editor). */
                    { id: "mik9cv56", defaultMessage: "{place, select, server {Set by this server’s environment · ends in <mono>{hint}</mono>} other {Set by this computer’s environment · ends in <mono>{hint}</mono>}}" },
                    { place, hint: setting.hint, mono },
                  )
                : !setting.secret && setting.value
                  ? intl.formatMessage(
                      /* i18n: A plugin's setting whose value comes from the environment the app was started in.
                         {value} is the value, in code type, like "eu-west". server: the app runs on a server (a
                         hosted editor). */
                      { id: "xd5lm7jm", defaultMessage: "{place, select, server {Set by this server’s environment · <mono>{value}</mono>} other {Set by this computer’s environment · <mono>{value}</mono>}}" },
                      { place, value: setting.value, mono },
                    )
                  : intl.formatMessage(
                      // i18n: A plugin's setting whose value comes from the environment the app was started in. server: the app runs on a server (a hosted editor).
                      { id: "wyenvzyk", defaultMessage: "{place, select, server {Set by this server’s environment} other {Set by this computer’s environment}}" },
                      { place },
                    )}
            </span>
          </span>
        </div>
        <Badge mark={null}>{/* i18n: Badge on a plugin's setting that comes from the environment the app was started in, so it can't be changed in the app. Keep it short. */ intl.formatMessage({ id: "zadm6yuv", defaultMessage: "Read-only" })}</Badge>
      </div>
      <p className="g-hint">{/* i18n: Under a plugin's setting that comes from the environment the app was started in. */ intl.formatMessage({ id: "knnzq1pp", defaultMessage: "It can’t be changed here. Change it where the app is started, then restart the app." })}</p>
    </div>
  );
}

/** A secret: write-only. Its status and last four characters, Replace and Remove. */
function SecretSetting({ plugin, setting, siteId }: SettingProps) {
  const intl = useIntl();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = settingProblem({ ...setting, required: true }, value);
    if (problem) {
      setError(
        value.trim()
          ? problem
          : /* i18n: Error under the box for a plugin's secret setting (a key or token) when Save is pressed with it empty. */ intl.formatMessage({ id: "jpn65ioi", defaultMessage: "Paste it first." }),
      );
      return;
    }
    setBusy("save");
    setError(null);
    try {
      await save(plugin, { [setting.key]: value.trim() }, siteId);
      setValue("");
      setEditing(false);
      notify({
        tone: "success",
        title: intl.formatMessage(SAVED, { label: setting.label }),
        // i18n: Toast body after a plugin's secret setting (a key or token) is saved.
        body: intl.formatMessage({ id: "r3kk8yq6", defaultMessage: "It’s kept with the app’s own keys and never shown again — only its last four characters." }),
      });
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("remove");
    try {
      await save(plugin, { [setting.key]: null }, siteId);
      notify({
        tone: "neutral",
        // i18n: Toast title after a plugin's secret setting (a key or token) is removed. {label} is the setting's name from the plugin, like "API key".
        title: intl.formatMessage({ id: "o8u3sq96", defaultMessage: "{label} removed" }, { label: setting.label }),
      });
    } catch (caught) {
      notify({
        tone: "danger",
        // i18n: Toast title when removing a plugin's secret setting failed. {label} is the setting's name from the plugin, like "API key".
        title: intl.formatMessage({ id: "g575fv91", defaultMessage: "Couldn’t remove the {label}" }, { label: setting.label }),
        body: errorShape(caught).message,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="plg-setting">
      <div className="plg-setting__row">
        <div className="plg-setting__text">
          <span className="g-label" id={`${inputId}-label`}>
            {setting.required
              ? setting.label
              : intl.formatMessage(
                  // i18n: The name of a plugin's optional secret setting, then a faint "optional". {label} is the setting's name from the plugin, like "API key".
                  { id: "o7ddd7lv", defaultMessage: "{label}<faint> · optional</faint>" },
                  { label: setting.label, faint: (chunks) => <span className="g-faint">{chunks}</span> },
                )}
          </span>
          <span className={setting.configured ? "plg-setting__status" : "plg-setting__status g-faint"}>
            {setting.configured ? <ProofMark kind="reg" className="app-secret__ok" /> : null}
            <span>
              {setting.configured
                ? setting.hint
                  ? /* i18n: A plugin's secret setting (a key or token) that has a value, never shown: only its last four characters. {hint} is those characters, like "4f2a", in code type. */ intl.formatMessage({ id: "fmkqxsb7", defaultMessage: "Set · ends in <mono>{hint}</mono>" }, { hint: setting.hint, mono })
                  : /* i18n: A plugin's secret setting (a key or token) that has a value, never shown. */ intl.formatMessage({ id: "ft8pjwqg", defaultMessage: "Set" })
                : secretLine(setting)}
            </span>
          </span>
        </div>
        {editing ? null : (
          <div className="app-secret__actions">
            {setting.configured ? (
              <Button
                size="sm"
                variant="danger-quiet"
                busy={busy === "remove"}
                // i18n: Screen-reader label of the Remove button while a plugin's secret setting is being removed.
                busyLabel={intl.formatMessage({ id: "lzzbxt5f", defaultMessage: "Removing" })}
                onClick={() => void remove()}
                // i18n: Screen-reader label of the Remove button of a plugin's secret setting. {label} is the setting's name from the plugin, like "API key".
                aria-label={intl.formatMessage({ id: "xo9jf52q", defaultMessage: "Remove the {label}" }, { label: setting.label })}
              >
                {/* i18n: Button that removes the value of a plugin's secret setting (a key or token). Keep it short. */ intl.formatMessage({ id: "e4qa0m3z", defaultMessage: "Remove" })}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              icon="key"
              onClick={() => setEditing(true)}
              aria-label={
                setting.configured
                  ? /* i18n: Screen-reader label of the Replace… button of a plugin's secret setting. {label} is the setting's name from the plugin, like "API key". */ intl.formatMessage({ id: "nagzvwma", defaultMessage: "Replace the {label}" }, { label: setting.label })
                  : /* i18n: Screen-reader label of the Add… button of a plugin's secret setting. {label} is the setting's name from the plugin, like "API key". */ intl.formatMessage({ id: "kvre5xmp", defaultMessage: "Add the {label}" }, { label: setting.label })
              }
            >
              {setting.configured
                ? /* i18n: Button that opens a box to paste a new value for a plugin's secret setting that has one. Keep it short. */ intl.formatMessage({ id: "pixn7yzk", defaultMessage: "Replace…" })
                : /* i18n: Button that opens a box to paste the value of a plugin's secret setting that has none. Keep it short. */ intl.formatMessage({ id: "gg7elsfl", defaultMessage: "Add…" })}
            </Button>
          </div>
        )}
      </div>
      {setting.help && !editing ? <p className="g-hint">{setting.help}</p> : null}
      {editing ? (
        <form className="app-secret__form" onSubmit={submit}>
          <Field
            // i18n: Screen-reader label of the box for a new value of a plugin's secret setting. {label} is the setting's name from the plugin, like "API key".
            label={intl.formatMessage({ id: "ijjm94t3", defaultMessage: "New {label}" }, { label: setting.label })}
            hideLabel
            error={error ?? undefined}
            hint={setting.help}
          >
            <Input
              type="password"
              mono
              autoComplete="off"
              spellCheck={false}
              placeholder={setting.placeholder ?? /* i18n: Placeholder of the box for a plugin's secret setting (a key or token), when the plugin gives no sample. */ intl.formatMessage({ id: "vq1yojpb", defaultMessage: "Paste it here" })}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoFocus
            />
          </Field>
          <div className="app-secret__actions">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                setEditing(false);
                setValue("");
                setError(null);
              }}
            >
              {/* i18n: Button that closes the box for a plugin's secret setting without saving. */ intl.formatMessage({ id: "beawsatd", defaultMessage: "Cancel" })}
            </Button>
            <Button size="sm" variant="primary" type="submit" busy={busy === "save"} busyLabel={intl.formatMessage(SAVING)}>
              {intl.formatMessage(SAVE)}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** A plain value: shown and edited in place; emptied, it's removed. */
function TextSetting({ plugin, setting, siteId }: SettingProps) {
  const intl = useIntl();
  const [value, setValue] = useState(setting.value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(setting.value ?? ""), [setting.value]);
  const dirty = value.trim() !== (setting.value ?? "");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = settingProblem(setting, value);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await save(plugin, { [setting.key]: value.trim() ? value.trim() : null }, siteId);
      notify({ tone: "success", title: intl.formatMessage(SAVED, { label: setting.label }) });
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="plg-setting plg-setting--text" onSubmit={submit}>
      <Field
        label={setting.label}
        aside={
          setting.required ? (
            <span className="plg-required">{/* i18n: Beside the name of a plugin's setting that it needs. Keep it short. */ intl.formatMessage({ id: "fgza4o6l", defaultMessage: "Required" })}</span>
          ) : (
            <span className="g-faint">{/* i18n: Beside the name of a plugin's setting it can do without. Keep it short. */ intl.formatMessage({ id: "xln8d3mr", defaultMessage: "Optional" })}</span>
          )
        }
        error={error ?? undefined}
        hint={setting.help}
      >
        <Input mono spellCheck={false} placeholder={setting.placeholder} value={value} onChange={(event) => setValue(event.target.value)} />
      </Field>
      <Button size="sm" variant="secondary" type="submit" disabled={!dirty} busy={busy} busyLabel={intl.formatMessage(SAVING)}>
        {intl.formatMessage(SAVE)}
      </Button>
    </form>
  );
}

/** Whether a toggle reads as on: what is saved, else its default. */
const isOn = (setting: PluginSettingInfo) => /^(on|yes|true|1)$/i.test((setting.value ?? setting.default ?? "off").trim());

/**
 * An on/off switch, saved the moment it changes, with Undo. A switch that
 * lets the assistant act outside the app (it switches a tool on) is drawn
 * as a decision: its consequence sits beside it in full ink, not as a hint.
 */
function ToggleSetting({ plugin, setting, siteId }: SettingProps) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = isOn(setting);
  const decision = Boolean(setting.switchesOn?.length);
  const consequence = setting.consequence;

  const set = async (next: boolean, undoable = true) => {
    setBusy(true);
    setError(null);
    try {
      await save(plugin, { [setting.key]: next ? "on" : "off" }, siteId);
      notify({
        tone: "neutral",
        title: next
          ? /* i18n: Toast title after a plugin's on/off setting is switched on; the toast's body is the setting's name. */ intl.formatMessage({ id: "ds0svtmb", defaultMessage: "Switched on" })
          : /* i18n: Toast title after a plugin's on/off setting is switched off; the toast's body is the setting's name. */ intl.formatMessage({ id: "awo75yac", defaultMessage: "Switched off" }),
        body: setting.label,
        ...(undoable
          ? {
              action: {
                // i18n: Toast button that switches a plugin's on/off setting back. Keep it short.
                label: intl.formatMessage({ id: "p6w0ydm9", defaultMessage: "Undo" }),
                onClick: () => void set(!next, false),
              },
            }
          : {}),
      });
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  if (!decision) {
    return (
      <div className="plg-setting">
        <Toggle checked={on} disabled={busy} onChange={(next) => void set(next)} label={setting.label} description={consequence ?? setting.help} />
        {consequence && setting.help ? <p className="g-hint">{setting.help}</p> : null}
        {error ? (
        <p className="g-error-text" role="alert">
          <ProofMark kind="bang" />
          {error}
        </p>
      ) : null}
      </div>
    );
  }
  return (
    <div className={on ? "plg-setting plg-decision plg-decision--on" : "plg-setting plg-decision"}>
      <label className="plg-decision__row">
        <span className="plg-decision__text">
          <span className="plg-decision__label">{setting.label}</span>
          {consequence ? (
            <span className="plg-decision__consequence">
              <ProofMark kind="bang" />
              <span>{consequence}</span>
            </span>
          ) : null}
        </span>
        <span className="plg-decision__state" aria-hidden="true">
          {on
            ? /* i18n: Beside the switch of a plugin's setting that lets the assistant act outside the app: it is on. Keep it short. */ intl.formatMessage({ id: "z97lrnfc", defaultMessage: "On" })
            : /* i18n: Beside the switch of a plugin's setting that lets the assistant act outside the app: it is off. Keep it short. */ intl.formatMessage({ id: "qeir95j2", defaultMessage: "Off" })}
        </span>
        <Toggle checked={on} disabled={busy} onChange={(next) => void set(next)} aria-label={setting.label} />
      </label>
      {setting.help ? <p className="g-hint">{setting.help}</p> : null}
      {error ? (
        <p className="g-error-text" role="alert">
          <ProofMark kind="bang" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** One of a fixed list of choices, saved the moment it changes. */
function SelectSetting({ plugin, setting, siteId }: SettingProps) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = setting.value ?? setting.default ?? "";

  const choose = async (next: string) => {
    if (next === current) return;
    setBusy(true);
    setError(null);
    try {
      await save(plugin, { [setting.key]: next || null }, siteId);
      notify({ tone: "success", title: intl.formatMessage(SAVED, { label: setting.label }) });
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="plg-setting">
      <Field label={setting.label} error={error ?? undefined} hint={setting.help}>
        <Select
          value={current}
          disabled={busy}
          options={(setting.options ?? []).map((option) => ({ value: option.value, label: option.label }))}
          placeholder={setting.default ? undefined : /* i18n: Placeholder of the list of choices of a plugin's setting that has nothing chosen yet. */ intl.formatMessage({ id: "ujnmahaa", defaultMessage: "Choose…" })}
          onChange={(next) => void choose(next)}
        />
      </Field>
    </div>
  );
}

/** A key managed AI mode handles: never a box to paste one into, and never any of the deployment's key. */
function ManagedKeySetting({ setting, managed, disabled }: { setting: PluginSettingInfo; managed: NonNullable<PluginSettingInfo["managed"]>; disabled: boolean }) {
  const intl = useIntl();
  // Included but missing: the deployment hasn't supplied it (yet). Nothing here can add it.
  const missing = managed === "included" && !disabled && !setting.configured;
  const off = disabled || missing || managed === "not-offered";
  return (
    <div className="plg-setting">
      <div className="plg-setting__row">
        <div className="plg-setting__text">
          <span className="g-label">{setting.label}</span>
          <span className="plg-setting__status">
            <ProofMark kind={off ? "stet" : "reg"} className={off ? "g-faint" : "app-secret__ok"} />
            <span>
              {managed === "not-offered"
                ? /* i18n: In place of a plugin's key (such as Gemini's), when the AI that Galley Cloud provides doesn't offer that plugin's assistant service, so the credits don't pay for it. Glossary: Galley AI credits ("Galley" stays English). */ intl.formatMessage({ id: "qs3mdtqi", defaultMessage: "Not included with your Galley AI credits" })
                : disabled
                ? /* i18n: In place of a plugin's key that Galley Cloud provides (OpenRouter, Gemini, OpenAI, Google), when the AI it provides is switched off for this site. */ intl.formatMessage({ id: "t3y528c4", defaultMessage: "Switched off for this site" })
                : missing
                ? /* i18n: In place of a plugin's key that Galley Cloud provides (OpenRouter, Gemini, OpenAI, Google), when the server hasn't been given it yet: nobody here can add it. */ intl.formatMessage({ id: "edb74xh7", defaultMessage: "Not set up on this server yet" })
                : /* i18n: In place of a plugin's key that Galley Cloud provides (OpenRouter, Gemini, OpenAI, Google): the credits pay for it. Glossary: Galley AI credits ("Galley" stays English). */ intl.formatMessage({ id: "ceexh0xv", defaultMessage: "Included with your Galley AI credits" })}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Every setting a plugin declares, drawn from its own declaration. */
export function PluginSettings({ plugin, siteId }: { plugin: PluginInfo; siteId?: string }) {
  const intl = useIntl();
  const { disabled: aiDisabled } = useManagedAi();

  if (plugin.settings.length === 0) return null;

  return (
    <div
      className="plg-settings"
      role="group"
      // i18n: Screen-reader label of the group of a plugin's settings in its details. {plugin} is the plugin's name, like "OpenRouter".
      aria-label={intl.formatMessage({ id: "fyows41t", defaultMessage: "{plugin} settings" }, { plugin: plugin.displayName })}
    >
      {plugin.settings.map((setting) =>
        setting.managed ? (
          <ManagedKeySetting key={setting.key} setting={setting} managed={setting.managed} disabled={aiDisabled} />
        ) : setting.source === "env" ? (
          <EnvSetting key={setting.key} setting={setting} />
        ) : setting.secret ? (
          <SecretSetting key={setting.key} plugin={plugin} setting={setting} siteId={siteId} />
        ) : setting.type === "toggle" ? (
          <ToggleSetting key={setting.key} plugin={plugin} setting={setting} siteId={siteId} />
        ) : setting.type === "select" ? (
          <SelectSetting key={setting.key} plugin={plugin} setting={setting} siteId={siteId} />
        ) : (
          <TextSetting key={setting.key} plugin={plugin} setting={setting} siteId={siteId} />
        ),
      )}
    </div>
  );
}
