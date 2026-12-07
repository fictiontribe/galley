import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { useQuery } from "@/lib/query";
import { keys } from "@/lib/sync";
import { Field, ProofMark, Select, Skeleton } from "@/ui";
import { modelFacts, modelOptionLabel } from "./cost";
import { preferredProvider, useVideoPrefs } from "./prefs";

/**
 * App settings › Videos: which service makes videos when more than one is
 * set up, and its model — kept with the app's other settings (prefs.ts).
 * With no plugin that makes videos, it says how to get one.
 */
export function VideoSettingsSection() {
  const intl = useIntl();
  const providers = useQuery(keys.videoProviders(), () => api("GET /api/videos/providers"));
  const prefs = useVideoPrefs();
  const { managed, creditMillicents, disabled: aiDisabled } = useManagedAi();
  const list = providers.data?.providers ?? [];
  const provider = preferredProvider(list, prefs.provider);
  const model = provider?.models.find((item) => item.id === (prefs.provider === provider.id ? prefs.model : null)) ?? provider?.models.find((item) => item.id === provider.defaultModel);
  const pluginsLink = (chunks: ReactNode[]) => (
    <Link className="g-link" to="/plugins">
      {chunks}
    </Link>
  );

  return (
    <section className="app-settings__section" id="videos" aria-labelledby="videos-title">
      <header className="app-settings__section-head">
        <h2 className="app-section__title" id="videos-title">
          {/* i18n: Heading of the Videos section of App settings. */ intl.formatMessage({ id: "yfhcnc36", defaultMessage: "Videos" })}
        </h2>
        <p className="app-settings__section-text">
          {managed
            ? /* i18n: Under App settings › Videos on Galley Cloud. Media is the Media screen; the dialog is Generate a video. */ intl.formatMessage({ id: "hhn4yl34", defaultMessage: "Make short videos from a description in Media. Included with your Galley AI credits; the dialog shows the credit estimate before anything starts." })
            : /* i18n: Under App settings › Videos. Media is the Media screen; the dialog is Generate a video. */ intl.formatMessage({ id: "xsdvefob", defaultMessage: "Make short videos from a description in Media. A plugin makes them and its service charges for each one; the dialog shows the cost before anything starts." })}
        </p>
      </header>
      <div className="app-settings__section-body">
        {providers.loading ? <Skeleton height={60} /> : null}
        {!providers.loading && list.length === 0 ? (
          <p className="app-images-note">
            <ProofMark kind="stet" className="g-faint" />
            {managed ? (
              <span>
                {providers.status === "error"
                  ? /* i18n: In App settings › Videos when the list of video services can't be read. */ intl.formatMessage({ id: "af8m2kla", defaultMessage: "Couldn’t read the video services just now." })
                  : /* i18n: In App settings › Videos when no plugin that makes videos is turned on. */ intl.formatMessage({ id: "coaoiyb6", defaultMessage: "No plugin that makes videos is on." })}
              </span>
            ) : (
              <span>
                {providers.status === "error"
                  ? intl.formatMessage(
                      // i18n: In App settings › Videos when the list of video services can't be read. OpenRouter is a product name; <link> opens the Plugins screen.
                      { id: "rtarbi20", defaultMessage: "Couldn’t read the video services just now. OpenRouter comes with the app: turn it on and add its key in <link>Plugins</link>." },
                      { link: pluginsLink },
                    )
                  : intl.formatMessage(
                      // i18n: In App settings › Videos when no plugin that makes videos is turned on. OpenRouter is a product name; <link> opens the Plugins screen.
                      { id: "lulwewnp", defaultMessage: "No plugin that makes videos is on. OpenRouter comes with the app: turn it on and add its key in <link>Plugins</link>." },
                      { link: pluginsLink },
                    )}
              </span>
            )}
          </p>
        ) : null}
        <div className="app-form-row">
          {list.length > 1 ? (
            <Field label={/* i18n: Label of the menu of video services in App settings › Videos. Short. */ intl.formatMessage({ id: "d36wkyja", defaultMessage: "Service" })}>
              <Select
                value={provider?.id ?? ""}
                onChange={(id) => prefs.choose(id, list.find((item) => item.id === id)?.defaultModel ?? null)}
                options={list.map((item) => ({
                  value: item.id,
                  label: item.configured || managed ? item.label : /* i18n: Option of the video service menu in App settings › Videos, for a service whose key isn't added yet. {provider} is its name. */ intl.formatMessage({ id: "f2m1061p", defaultMessage: "{provider} (no key)" }, { provider: item.label }),
                }))}
              />
            </Field>
          ) : null}
          {provider ? (
            <Field
              label={
                list.length > 1
                  ? /* i18n: Label of the menu of video models in App settings › Videos. Short. */ intl.formatMessage({ id: "o63on69g", defaultMessage: "Model" })
                  : /* i18n: Label of the menu of video models in App settings › Videos, when there is one service. {provider} is its name, such as OpenRouter. Short. */ intl.formatMessage({ id: "cldk0043", defaultMessage: "{provider} model" }, { provider: provider.label })
              }
              hint={model ? modelFacts(model) : undefined}
            >
              <Select
                value={model?.id ?? ""}
                onChange={(id) => prefs.choose(provider.id, id)}
                options={provider.models.map((item) => ({ value: item.id, label: modelOptionLabel(item, managed ? creditMillicents : undefined) }))}
              />
            </Field>
          ) : null}
        </div>
        {managed ? (
          provider ? (
            <p className="app-images-note">
              <ProofMark kind={aiDisabled ? "stet" : "reg"} className={aiDisabled ? "g-faint" : "app-secret__ok"} />
              <span>
                {aiDisabled
                  ? /* i18n: In App settings › Videos on a Galley Cloud site whose AI is switched off. */ intl.formatMessage({ id: "fvtt3uq6", defaultMessage: "Switched off for this site." })
                  : /* i18n: In App settings › Videos on Galley Cloud: videos are paid for with the AI credits. */ intl.formatMessage({ id: "h1rikrhf", defaultMessage: "Included with your Galley AI credits." })}
              </span>
            </p>
          ) : null
        ) : provider && !provider.configured ? (
          <p className="app-images-note">
            <ProofMark kind="stet" className="g-faint" />
            <span>
              {intl.formatMessage(
                // i18n: In App settings › Videos when the chosen video service has no key yet. {provider} is its name, such as OpenRouter; <link> opens the Plugins screen.
                { id: "aepiehsr", defaultMessage: "{provider} needs its API key before it can make videos. <link>Add it in Plugins</link>" },
                { provider: provider.label, link: pluginsLink },
              )}
            </span>
          </p>
        ) : null}
      </div>
    </section>
  );
}
