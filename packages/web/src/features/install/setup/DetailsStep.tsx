/**
 * First run, step 3: everything else on one screen — the publishing name and
 * email (needed; with accounts, only for what publishes with nobody signed
 * in), the live address and the assistant's service and key (both can wait).
 * Whatever whoever runs the server set is shown as set there, not editable.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { api, errorShape } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { message } from "@/lib/intl";
import { setQueryData, useQuery } from "@/lib/query";
import { keys } from "@/lib/sync";
import { useAccount } from "@/lib/may";
import { Badge, Button, Field, Input, SegmentedControl } from "@/ui";
import { detailsProblems, detailsRequest, isFixed } from "../logic";
import { Problem } from "../parts";
import { StepHead, type StepProps } from "./head";

function Part({ title, why, children }: { title: string; why: string; children: ReactNode }) {
  return (
    <section className="setup__part">
      <div>
        <h2 className="app-section__title">{title}</h2>
        <p className="setup__part-why">{why}</p>
      </div>
      {children}
    </section>
  );
}

function SetOnServer({ value }: { value: ReactNode }) {
  const intl = useIntl();
  return (
    <div className="setup__readonly">
      <div className="setup__readonly-head">
        <span className="setup__readonly-value">{value}</span>
        <Badge mark={null}>{/* i18n: Badge in first run's A few details, beside a value whoever runs the server set when starting it. Short. */ intl.formatMessage({ id: "w88vaop5", defaultMessage: "Set on the server" })}</Badge>
      </div>
      <span className="g-hint">{/* i18n: First run's A few details: under a value set on the server. */ intl.formatMessage({ id: "lyau3ugu", defaultMessage: "Set by whoever runs the server, so it can’t be changed here." })}</span>
    </div>
  );
}

/**
 * With accounts, every person's publishes carry their own name (core
 * workspace/author.ts). The install's name is left for what publishes with
 * nobody signed in — the server's access key, used by scripts and AI tools —
 * and for an account that has no name and e-mail yet.
 */
/* i18n: First run's A few details, under Publishing name, on an editor with accounts: what the editor's own
   publishing name is still for. The access key is a key to this server's API, for scripts and AI tools. */
export const ACCOUNTS_PUBLISHING_LINE = message({
  id: "t18564oy",
  defaultMessage: "What people publish here carries their own name. This one is for versions published with nobody signed in, by a script or an AI tool using this server’s access key.",
});

/** The other service the assistant can run on here, through the plugin that comes with the app, and the key it uses. */
const GEMINI = "gemini";
const ANTHROPIC = "anthropic";

export function DetailsStep({ status, onStatus, heading }: StepProps) {
  const intl = useIntl();
  const { managed } = useManagedAi();
  const siteId = status.site.id;
  // The site's own settings may already name its live address: offer it.
  const site = useQuery(siteId ? keys.site(siteId) : ["site", "none"], () => api("GET /api/sites/:siteId", { params: { siteId: siteId ?? "" } }), { enabled: Boolean(siteId) && !status.liveUrl });
  // The owner's own account (made at the first step) is the likeliest publishing name.
  const account = useAccount();
  const [name, setName] = useState(status.author?.name ?? account?.name ?? "");
  const [email, setEmail] = useState(status.author?.email ?? account?.email ?? "");
  const [liveUrl, setLiveUrl] = useState(status.liveUrl ?? "");
  const [liveTouched, setLiveTouched] = useState(false);
  // Until it answers, and where Gemini isn't offered, the step asks for the Anthropic key alone.
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const [chosen, setChosen] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [replacing, setReplacing] = useState<string | null>(null);
  const [problems, setProblems] = useState<ReturnType<typeof detailsProblems>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fixed = status.fixed;
  const ai = settings.data?.ai;
  const gemini = ai?.providers.find((provider) => provider.id === GEMINI);
  const services = (ai?.providers ?? []).filter((provider) => provider.id === ANTHROPIC || provider.id === GEMINI).map((provider) => ({ value: provider.id, label: provider.label }));
  // The one picked here, else the one in use; with only Gemini's key there, Gemini.
  const service = !gemini ? ANTHROPIC : (chosen ?? (ai?.provider === GEMINI || (gemini.configured && !status.assistantKey) ? GEMINI : ANTHROPIC));
  const onGemini = service === GEMINI;
  const secret = onGemini ? "google" : "anthropic";
  const key = (typed[service] ?? "").trim();
  const keySaved = onGemini ? Boolean(gemini?.configured) : status.assistantKey;
  const keySetOnServer = managed || (onGemini ? settings.data?.secrets.find((item) => item.name === "google")?.source === "env" : isFixed(fixed, "assistantKey"));
  /* i18n: First run's A few details: name of the choice of which AI company's models the assistant runs on, over a row of
     choices such as Anthropic and Gemini (and their name for screen readers). Keep it short. */
  const serviceLabel = intl.formatMessage({ id: "b423l5bm", defaultMessage: "Service" });

  useEffect(() => {
    const detected = site.data?.model.urls.production;
    if (detected && !liveTouched && !status.liveUrl) setLiveUrl(detected);
  }, [site.data, liveTouched, status.liveUrl]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const form = { name, email, liveUrl };
    const found = detailsProblems(status, form);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const body = detailsRequest(status, form);
      if (Object.keys(body).length > 0) await api("PUT /api/setup/details", { body });
      const saving = key !== "" && !keySetOnServer;
      if (saving) {
        await api("PUT /api/secrets/:name", { params: { name: secret }, body: { value: key } });
        setTyped({});
      }
      // A service is chosen only once its key is there (the server refuses it before).
      if (ai && ai.provider !== service && (saving || keySaved)) setQueryData(keys.settings(), await api("PATCH /api/settings", { body: { ai: { provider: service } } }));
      onStatus(await api("POST /api/setup/finish"));
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="wizard-form" onSubmit={(event) => void submit(event)} noValidate>
      <StepHead
        heading={heading}
        // i18n: Heading of first run's third step: the publishing name, live address and the assistant's key.
        title={intl.formatMessage({ id: "uhsdyh85", defaultMessage: "A few details." })}
        // i18n: Under “A few details.” in first run.
        lede={intl.formatMessage({ id: "tf8qpr7n", defaultMessage: "Only the name and email are needed now. Everything here can be changed later." })}
      />

      <Part
        // i18n: First run's A few details: heading of the part for the name and e-mail versions are published under.
        title={intl.formatMessage({ id: "ite4a239", defaultMessage: "Publishing name" })}
        why={
          account
            ? intl.formatMessage(ACCOUNTS_PUBLISHING_LINE)
            : /* i18n: First run's A few details, under Publishing name, on an editor with one shared password (no accounts). Version history is a screen. */ intl.formatMessage({
                id: "zx0k1po8",
                defaultMessage: "Each version published from this editor is recorded with this name and email, in Version history and in the repository.",
              })
        }
      >
        {isFixed(fixed, "author") ? (
          <SetOnServer
            value={
              status.author ? (
                <>
                  {status.author.name} <span className="g-mono">&lt;{status.author.email}&gt;</span>
                </>
              ) : (
                /* i18n: First run's A few details, when whoever runs the server set no publishing name. Short. */ intl.formatMessage({ id: "msihzdr9", defaultMessage: "Not given" })
              )
            }
          />
        ) : (
          <div className="app-form-row">
            <Field label={/* i18n: First run's A few details: label of the publishing name's name field. */ intl.formatMessage({ id: "mg6cu4kw", defaultMessage: "Name" })} error={problems.name}>
              <Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" data-autofocus />
            </Field>
            <Field label={/* i18n: First run's A few details: label of the publishing name's e-mail field. */ intl.formatMessage({ id: "h1dc2acv", defaultMessage: "Email" })} error={problems.email}>
              <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
            </Field>
          </div>
        )}
      </Part>

      <Part
        // i18n: First run's A few details: heading of the part for the live site's address, the one visitors use.
        title={intl.formatMessage({ id: "wbn3ad54", defaultMessage: "Live address" })}
        // i18n: Under Live address in first run. Proof is the screen of changes waiting to be published.
        why={intl.formatMessage({ id: "rdo9dt7v", defaultMessage: "Where visitors see the site. Proof shows your changes beside it, so you can compare before publishing." })}
      >
        {isFixed(fixed, "liveUrl") ? (
          <SetOnServer value={<span className={status.liveUrl ? "g-mono" : undefined}>{status.liveUrl ?? /* i18n: First run's A few details, when whoever runs the server set no live address. Short. */ intl.formatMessage({ id: "qn5puk96", defaultMessage: "Not given" })}</span>} />
        ) : (
          <Field
            // i18n: Screen reader name of the live address field in first run (the heading above shows it).
            label={intl.formatMessage({ id: "nxlmq2ov", defaultMessage: "Live address" })}
            hideLabel
            // i18n: Hint under the live address field in first run: it may be left empty. Short.
            hint={intl.formatMessage({ id: "nivosbc5", defaultMessage: "Optional" })}
            error={problems.liveUrl}
          >
            <Input
              type="url"
              mono
              value={liveUrl}
              placeholder={/* i18n-ignore: a sample address */ "https://www.example.com"}
              onChange={(event) => {
                setLiveTouched(true);
                setLiveUrl(event.target.value);
              }}
            />
          </Field>
        )}
      </Part>

      <Part
        // i18n: First run's A few details: heading of the part for the assistant's key. The assistant is the AI you chat with in the editor.
        title={intl.formatMessage({ id: "dxje0w9t", defaultMessage: "Assistant" })}
        why={
          gemini
            ? /* i18n: Under Assistant in first run. Anthropic and Gemini are names of AI services: keep them as they are. */ intl.formatMessage({
                id: "abxkbqtz",
                defaultMessage: "The assistant changes pages when you ask in chat. It works with your own API key, from Anthropic or for Google’s Gemini, stored on the server and never shown again.",
              })
            : /* i18n: Under Assistant in first run. Anthropic is a company name: keep it as it is. */ intl.formatMessage({
                id: "rz3eehwn",
                defaultMessage: "The assistant changes pages when you ask in chat. It works with your own Anthropic API key, stored on the server and never shown again.",
              })
        }
      >
        {gemini ? (
          <Field
            label={serviceLabel}
            group
            // i18n: First run's A few details: hint under the choice of service the assistant runs on. Anthropic is a company name.
            hint={intl.formatMessage({ id: "nxuhbekr", defaultMessage: "Translation and search descriptions always use Anthropic." })}
          >
            <SegmentedControl label={serviceLabel} options={services} value={service} onChange={setChosen} />
          </Field>
        ) : null}
        {keySetOnServer ? (
          <SetOnServer
            value={
              keySaved
                ? /* i18n: First run's A few details, when whoever runs the server set the assistant's key. Short. */ intl.formatMessage({ id: "lxha6rqr", defaultMessage: "A key is set" })
                : /* i18n: First run's A few details, when whoever runs the server set no key for the assistant. Short. */ intl.formatMessage({ id: "nxow7gpu", defaultMessage: "No key" })
            }
          />
        ) : keySaved && replacing !== service ? (
          <p className="install-note">
            {intl.formatMessage(
              /* i18n: First run's A few details, when the assistant's key is saved already. The text between <button> and
                 </button> is a link-style button that shows the key field to paste another: keep its words short. */
              { id: "qdsmyoa6", defaultMessage: "A key is saved. <button>Replace it</button>" },
              {
                button: (chunks) => (
                  <button type="button" className="app-link-button" onClick={() => setReplacing(service)}>
                    {chunks}
                  </button>
                ),
              },
            )}
          </p>
        ) : (
          <Field
            key={service}
            label={
              onGemini
                ? /* i18n: First run's A few details: label of the field for the assistant's key when it runs on Gemini. Google AI is a service's name: keep it as it is. */ intl.formatMessage({ id: "uffdlf12", defaultMessage: "Google AI API key" })
                : /* i18n: First run's A few details: label of the field for the assistant's key. Anthropic is a company name: keep it as it is. */ intl.formatMessage({ id: "yo6vrm3d", defaultMessage: "Anthropic API key" })
            }
            // i18n: Hint under the assistant's API key field in first run. App settings is a screen.
            hint={intl.formatMessage({ id: "drqbzfu7", defaultMessage: "Optional. You can add it later in App settings" })}
          >
            <Input type="password" mono autoComplete="off" spellCheck={false} value={key} placeholder={onGemini ? /* i18n-ignore: the start of a sample key */ "AIza…" : /* i18n-ignore: the start of a sample key */ "sk-ant-…"} onChange={(event) => setTyped({ ...typed, [service]: event.target.value })} />
          </Field>
        )}
      </Part>

      {problem ? <Problem>{problem}</Problem> : null}
      <div className="wizard-actions">
        <span className="g-toolbar__spacer" />
        <Button type="submit" variant="primary" busy={busy} busyLabel={/* i18n: The Finish button's label while first run finishes. Short. */ intl.formatMessage({ id: "f58z4f74", defaultMessage: "Finishing…" })}>
          {/* i18n: Button that ends first run's last step. Short. */ intl.formatMessage({ id: "qhjk568l", defaultMessage: "Finish" })}
        </Button>
      </div>
    </form>
  );
}
