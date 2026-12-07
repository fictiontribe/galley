/**
 * Capture settings for one site: who may send, who is told, spam protection,
 * the server-to-server key, and forwarding secrets. Stored by the app (never
 * in the site's files); secrets are shown only as "set".
 */
import { useEffect, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { CaptureSettings, CaptureSettingsPatch, InboxFormSummary } from "@galley/core/api";
import { api, errorShape } from "@/lib/api";
import { setQueryData } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Dialog, Field, Input, Textarea } from "@/ui";
import { inboxKeys } from "./data";
import { ReachText } from "./ReachNote";

function lines(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="app-capture__section">
      <header className="app-capture__head">
        <h3 className="app-capture__title">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

export interface CaptureSettingsDialogProps {
  siteId: string;
  open: boolean;
  onClose: () => void;
  settings: CaptureSettings;
  forms: InboxFormSummary[];
}

export function CaptureSettingsDialog({ siteId, open, onClose, settings, forms }: CaptureSettingsDialogProps) {
  const intl = useIntl();
  const [origins, setOrigins] = useState("");
  const [notifyDraft, setNotifyDraft] = useState<Record<string, string>>({});
  const [perIp, setPerIp] = useState("");
  const [perForm, setPerForm] = useState("");
  const [secretName, setSecretName] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setOrigins(settings.origins.extra.join("\n"));
    setNotifyDraft(Object.fromEntries(forms.map((form) => [form.id, (settings.notify[form.id] ?? []).join(", ")])));
    setPerIp(String(settings.rateLimits.perIpPerMinute));
    setPerForm(String(settings.rateLimits.perFormPerMinute));
    setShownKey(null);
    setError(null);
    // Only when the dialog opens: typing must not be overwritten by a live refresh.
  }, [open]);

  const patch = async (body: CaptureSettingsPatch, done?: string) => {
    setSaving(true);
    setError(null);
    try {
      const next = await api("PATCH /api/sites/:siteId/capture", { params: { siteId }, body });
      setQueryData(inboxKeys.capture(siteId), next);
      if (done) notify({ tone: "success", title: done });
      return true;
    } catch (failure) {
      setError(errorShape(failure).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    const notifyPatch = Object.fromEntries(Object.entries(notifyDraft).map(([formId, text]) => [formId, lines(text)]));
    const ok = await patch(
      { extraOrigins: lines(origins), notify: notifyPatch, rateLimits: { perIpPerMinute: Number(perIp), perFormPerMinute: Number(perForm) } },
      // i18n: Toast after the Capture settings dialog was saved.
      intl.formatMessage({ id: "jtqhecnb", defaultMessage: "Capture settings saved" }),
    );
    if (ok) onClose();
  };

  const key = async (action: "rotate" | "remove") => {
    try {
      const result = await api("POST /api/sites/:siteId/capture/key", { params: { siteId }, body: { action } });
      setQueryData(inboxKeys.capture(siteId), result.settings);
      setShownKey(result.key);
    } catch (failure) {
      setError(errorShape(failure).message);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      // i18n: Title of the Inbox's Capture settings dialog: how the site's forms send submissions to this app.
      title={intl.formatMessage({ id: "pupmtycu", defaultMessage: "Capture settings" })}
      // i18n: Under the Capture settings dialog's title.
      description={intl.formatMessage({ id: "ywsp7o2p", defaultMessage: "How this site’s forms reach the inbox. Kept by this app, not published with the site." })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Capture settings dialog: button that closes it without saving. */ intl.formatMessage({ id: "qvc63uo0", defaultMessage: "Keep as it was" })}
          </Button>
          <Button
            variant="primary"
            busy={saving}
            // i18n: Capture settings dialog: the Save settings button while it saves.
            busyLabel={intl.formatMessage({ id: "p6lgfjql", defaultMessage: "Saving…" })}
            onClick={() => void save()}
          >
            {/* i18n: Capture settings dialog: button that saves it. */ intl.formatMessage({ id: "zgzua17x", defaultMessage: "Save settings" })}
          </Button>
        </>
      }
    >
      <div className="app-capture">
        {error ? (
          <p className="g-error-text" role="alert">
            {error}
          </p>
        ) : null}
        <Section
          // i18n: Capture settings dialog: heading of the section with the address the site's forms send to.
          title={intl.formatMessage({ id: "et0c2rki", defaultMessage: "Capture address" })}
        >
          <ReachText settings={settings} />
        </Section>

        <Section
          // i18n: Capture settings dialog: heading of the section on which web addresses (origins) may send submissions.
          title={intl.formatMessage({ id: "wyxdz49b", defaultMessage: "Who can send" })}
        >
          <p className="app-capture__text">
            {settings.origins.site.length
              ? intl.formatMessage(
                  /* i18n: Capture settings dialog, Who can send: the site's own addresses, which may always send. {addresses} is
                     a list of web addresses joined by commas, shown in code type. */
                  { id: "b61n0tpm", defaultMessage: "The site’s own addresses: <code>{addresses}</code>." },
                  { addresses: settings.origins.site.join(", "), code: (chunks) => <span className="g-mono">{chunks}</span> },
                )
              : /* i18n: Capture settings dialog, Who can send: when the site's settings have no live or staging address. */ intl.formatMessage({
                  id: "zav2zgfv",
                  defaultMessage: "The site has no live or staging address in its settings yet, so only the addresses below can send.",
                })}
            {settings.origins.loopback ? (
              <>
                {" "}
                {/* i18n: Capture settings dialog, Who can send: a sentence after the one about the site's own addresses. Previews are the site's preview pages. */ intl.formatMessage({
                  id: "q4hnculx",
                  defaultMessage: "Previews on this computer can send too.",
                })}
              </>
            ) : (
              ""
            )}
          </p>
          <Field
            // i18n: Capture settings dialog: label of the box for more web addresses that may send submissions.
            label={intl.formatMessage({ id: "y6cjw5zy", defaultMessage: "Other addresses allowed to send" })}
            // i18n: Capture settings dialog: hint under Other addresses allowed to send. https://landing.example.com is a sample address: keep it.
            hint={intl.formatMessage({ id: "irfkudwl", defaultMessage: "One per line, like https://landing.example.com" })}
          >
            <Textarea value={origins} onChange={(event) => setOrigins(event.target.value)} rows={2} mono />
          </Field>
        </Section>

        <Section
          // i18n: Capture settings dialog: heading of the section on who gets an e-mail when a submission arrives.
          title={intl.formatMessage({ id: "rqie9ddj", defaultMessage: "E-mail alerts" })}
          aside={
            settings.mail.configured ? (
              <Badge tone="success">{/* i18n: Capture settings dialog: chip beside E-mail alerts when the server can send e-mail. Short. */ intl.formatMessage({ id: "tyq8hmq9", defaultMessage: "Mail is set up" })}</Badge>
            ) : (
              <Badge tone="warning">{/* i18n: Capture settings dialog: chip beside E-mail alerts when the server can't send e-mail yet. Short. */ intl.formatMessage({ id: "mjqgisbi", defaultMessage: "No mail settings" })}</Badge>
            )
          }
        >
          {settings.mail.configured ? (
            <p className="app-capture__text">
              {/* i18n: Capture settings dialog, E-mail alerts: the address alerts come from. {address} is an e-mail address. */ intl.formatMessage(
                { id: "jzo37ub6", defaultMessage: "Alerts are sent from {address}." },
                { address: settings.mail.from },
              )}
            </p>
          ) : (
            <p className="app-capture__text app-capture__text--warning">
              {intl.formatMessage(
                /* i18n: Capture settings dialog, E-mail alerts: when the server can't send e-mail. GALLEY_SMTP_URL and
                   GALLEY_MAIL_FROM are settings names, shown in code type: copy them exactly. Whoever runs the server is the
                   person or team who installed this app on it. */
                {
                  id: "lkzgfhww",
                  defaultMessage:
                    "No e-mail can be sent yet: this server has no mail settings. Whoever runs it sets <code>GALLEY_SMTP_URL</code> and <code>GALLEY_MAIL_FROM</code>. Addresses saved here are kept until then.",
                },
                { code: (chunks) => <span className="g-mono">{chunks}</span> },
              )}
              {settings.mail.problem ? ` ${settings.mail.problem}` : ""}
            </p>
          )}
          {forms.length === 0 ? (
            <p className="app-capture__text">{/* i18n: Capture settings dialog, E-mail alerts: when the site has no forms yet. */ intl.formatMessage({ id: "rdis14n2", defaultMessage: "Add a form to choose who hears about it." })}</p>
          ) : null}
          {forms.map((form) => (
            <Field
              key={form.id}
              label={form.name}
              // i18n: Capture settings dialog, E-mail alerts: hint under a form's box (labelled with the form's name) of who gets its alerts.
              hint={intl.formatMessage({ id: "d3yzncqe", defaultMessage: "E-mail addresses, separated by commas" })}
            >
              <Input
                value={notifyDraft[form.id] ?? ""}
                onChange={(event) => setNotifyDraft({ ...notifyDraft, [form.id]: event.target.value })}
                placeholder={/* i18n-ignore: a sample e-mail address */ "team@example.com"}
              />
            </Field>
          ))}
        </Section>

        <Section
          // i18n: Capture settings dialog: heading of the section on catching spam and limiting how many submissions arrive.
          title={intl.formatMessage({ id: "uhr1wbyn", defaultMessage: "Spam protection" })}
        >
          <p className="app-capture__text">
            {/* i18n: Capture settings dialog, Spam protection. Spam is the inbox's list of caught submissions. */ intl.formatMessage({
              id: "ug1v49bf",
              defaultMessage: "A hidden field and a minimum time catch most bots. What they catch goes to Spam, not away.",
            })}
          </p>
          <div className="app-capture__pair">
            <Field
              // i18n: Capture settings dialog, Spam protection: label of the most submissions one visitor may send in a minute.
              label={intl.formatMessage({ id: "ec10j0sm", defaultMessage: "Per visitor, each minute" })}
            >
              <Input type="number" min={1} max={10000} value={perIp} onChange={(event) => setPerIp(event.target.value)} />
            </Field>
            <Field
              // i18n: Capture settings dialog, Spam protection: label of the most submissions one form may take in a minute.
              label={intl.formatMessage({ id: "dwnn480x", defaultMessage: "Per form, each minute" })}
            >
              <Input type="number" min={1} max={10000} value={perForm} onChange={(event) => setPerForm(event.target.value)} />
            </Field>
          </div>
        </Section>

        <Section
          // i18n: Capture settings dialog: heading of the section on a key that lets a program on another server send submissions.
          title={intl.formatMessage({ id: "pvtrpqnr", defaultMessage: "Sending from another server" })}
          aside={
            settings.captureKey.enabled ? (
              <Badge tone="success">{/* i18n: Capture settings dialog: chip beside Sending from another server when a key is in use. Short. */ intl.formatMessage({ id: "x4avqfpk", defaultMessage: "Key on" })}</Badge>
            ) : (
              <Badge>{/* i18n: Capture settings dialog: chip beside Sending from another server when no key is in use. Short. */ intl.formatMessage({ id: "saa5dos7", defaultMessage: "Off" })}</Badge>
            )
          }
        >
          <p className="app-capture__text">
            {intl.formatMessage(
              /* i18n: Capture settings dialog, Sending from another server. X-Capture-Key is the name of an HTTP header, shown
                 in code type: copy it exactly. */
              {
                id: "ufkdz4wo",
                defaultMessage:
                  "Browsers always say which site they’re on, and only this site’s addresses are let in. A program on a server says nothing, so it needs a key, sent as the <code>X-Capture-Key</code> header.",
              },
              { code: (chunks) => <span className="g-mono">{chunks}</span> },
            )}
          </p>
          {shownKey ? (
            <div className="app-capture__key" role="status">
              <p>{/* i18n: Capture settings dialog: above a new key, shown once. */ intl.formatMessage({ id: "b1kygtyo", defaultMessage: "Copy this key now. It isn’t shown again." })}</p>
              <code className="g-mono">{shownKey}</code>
              <Button size="sm" variant="secondary" icon="copy" onClick={() => void navigator.clipboard?.writeText(shownKey)}>
                {/* i18n: Capture settings dialog: button that copies the new key. Short. */ intl.formatMessage({ id: "nhlh7097", defaultMessage: "Copy" })}
              </Button>
            </div>
          ) : settings.captureKey.enabled ? (
            <p className="app-capture__text">
              {/* i18n: Capture settings dialog: which key is in use. {hint} is the key's last few characters. */ intl.formatMessage(
                { id: "feqe8ld7", defaultMessage: "A key ending in {hint} is in use." },
                { hint: settings.captureKey.hint },
              )}
            </p>
          ) : null}
          <div className="app-capture__inline">
            <Button size="sm" variant="secondary" icon="key" onClick={() => void key("rotate")}>
              {settings.captureKey.enabled
                ? /* i18n: Capture settings dialog: button that replaces the key in use with a new one. */ intl.formatMessage({ id: "lmin91uq", defaultMessage: "Make a new key" })
                : /* i18n: Capture settings dialog: button that makes a key, so programs on other servers can send. */ intl.formatMessage({ id: "n79likti", defaultMessage: "Turn on with a key" })}
            </Button>
            {settings.captureKey.enabled ? (
              <Button size="sm" variant="quiet" onClick={() => void key("remove")}>
                {/* i18n: Capture settings dialog: button that removes the key, so programs on other servers can't send. Short. */ intl.formatMessage({ id: "gpva2stf", defaultMessage: "Turn off" })}
              </Button>
            ) : null}
          </div>
        </Section>

        <Section
          // i18n: Capture settings dialog: heading of the section of secret values a form's destinations can use.
          title={intl.formatMessage({ id: "fcz4c1cz", defaultMessage: "Forwarding secrets" })}
        >
          <p className="app-capture__text">
            {intl.formatMessage(
              /* i18n: Capture settings dialog, Forwarding secrets. A destination is where a form sends its submissions.
                 {syntax} is the code to write, {{secret:name}}, shown in code type. */
              { id: "m81fa39s", defaultMessage: "Values a server-side destination uses without them being in the site’s files: write <code>{syntax}</code> in its address or a header." },
              { syntax: "{{secret:name}}", code: (chunks) => <span className="g-mono">{chunks}</span> },
            )}
          </p>
          {settings.forwardSecrets.length ? (
            <ul className="app-capture__secrets">
              {settings.forwardSecrets.map((name) => (
                <li key={name}>
                  <span className="g-mono">{name}</span>
                  <Badge tone="success">{/* i18n: Capture settings dialog: chip beside a secret's name: it has a value (never shown). Short. */ intl.formatMessage({ id: "capny05t", defaultMessage: "Set" })}</Badge>
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() =>
                      void patch(
                        { forwardSecrets: { [name]: null } },
                        // i18n: Toast after a forwarding secret was removed in the Capture settings dialog.
                        intl.formatMessage({ id: "fehe5ck4", defaultMessage: "Secret removed" }),
                      )
                    }
                  >
                    {/* i18n: Capture settings dialog: button that removes a forwarding secret. Short. */ intl.formatMessage({ id: "bul7dkhh", defaultMessage: "Remove" })}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="app-capture__inline">
            <Input
              size="sm"
              mono
              value={secretName}
              onChange={(event) => setSecretName(event.target.value.toLowerCase())}
              // i18n: Capture settings dialog: placeholder of the box for a new forwarding secret's name. Short, lower case.
              placeholder={intl.formatMessage({ id: "wdee7ls2", defaultMessage: "name" })}
              // i18n: Capture settings dialog: screen reader label of the box for a new forwarding secret's name.
              aria-label={intl.formatMessage({ id: "tqq1qr3w", defaultMessage: "Secret name" })}
            />
            <Input
              size="sm"
              type="password"
              autoComplete="off"
              value={secretValue}
              onChange={(event) => setSecretValue(event.target.value)}
              // i18n: Capture settings dialog: placeholder of the box for a new forwarding secret's value. Short, lower case.
              placeholder={intl.formatMessage({ id: "pih6kalk", defaultMessage: "value" })}
              // i18n: Capture settings dialog: screen reader label of the box for a new forwarding secret's value.
              aria-label={intl.formatMessage({ id: "giu2bt0s", defaultMessage: "Secret value" })}
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={!secretName.trim() || !secretValue}
              onClick={() =>
                void patch(
                  { forwardSecrets: { [secretName.trim()]: secretValue } },
                  // i18n: Toast after a forwarding secret was added in the Capture settings dialog.
                  intl.formatMessage({ id: "etvta9x2", defaultMessage: "Secret saved" }),
                ).then((ok) => {
                  if (ok) {
                    setSecretName("");
                    setSecretValue("");
                  }
                })
              }
            >
              {/* i18n: Capture settings dialog: button that adds the forwarding secret typed beside it. */ intl.formatMessage({ id: "khs9437m", defaultMessage: "Add secret" })}
            </Button>
          </div>
        </Section>
      </div>
    </Dialog>
  );
}
