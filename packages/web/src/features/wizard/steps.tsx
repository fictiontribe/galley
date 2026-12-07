import { useState, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import type { StarterInfo } from "@galley/core/types";
import { joinWords } from "@/lib/format";
import type { QueryResult } from "@/lib/query";
import { ErrorState, Field, IconButton, Input, ProofMark, Skeleton, Textarea, cx } from "@/ui";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { DEFAULT_COLOR, MAX_PAGES, addPage, isHexColor, tones, type BriefDraft } from "./brief";

interface StepProps {
  draft: BriefDraft;
  update: (patch: Partial<BriefDraft>) => void;
  heading: RefObject<HTMLHeadingElement | null>;
}

function Head({ heading, title, lede }: { heading: RefObject<HTMLHeadingElement | null>; title: string; lede: ReactNode }) {
  return (
    <header className="wizard-head">
      <h1 ref={heading} tabIndex={-1} className="wizard-title">
        {title}
      </h1>
      <p className="wizard-lede">{lede}</p>
    </header>
  );
}

export function NameStep({ draft, update, heading }: StepProps) {
  const intl = useIntl();
  return (
    <>
      <Head
        heading={heading}
        title={/* i18n: Heading of the first of the new-site steps, where the site gets its name. */ intl.formatMessage({ id: "zea2n6zi", defaultMessage: "What’s the site called?" })}
        lede={/* i18n: Text under “What’s the site called?” in the new-site steps. */ intl.formatMessage({ id: "u8hbv9nl", defaultMessage: "Usually the organization’s name. You can change it later." })}
      />
      <Field label={/* i18n: Label of the site's name field in the new-site steps. */ intl.formatMessage({ id: "kbtuv601", defaultMessage: "Site name" })}>
        <Input
          value={draft.name}
          onChange={(event) => update({ name: event.target.value })}
          placeholder={/* i18n: Placeholder of the site's name field: a sample organization name (“e.g.” is “for example”). Any name that sounds local works. */ intl.formatMessage({ id: "ayxashq9", defaultMessage: "e.g. Harbour Dental" })}
          autoComplete="organization"
          maxLength={100}
          data-autofocus
        />
      </Field>
    </>
  );
}

export function StarterStep({ draft, update, heading, starters, noKey }: StepProps & { starters: QueryResult<StarterInfo[]>; noKey: boolean }) {
  const intl = useIntl();
  return (
    <>
      <Head
        heading={heading}
        title={/* i18n: Heading of the new-site step where a starter (a ready-made site to begin from) is chosen. Starter is a glossary term. */ intl.formatMessage({ id: "vbcl81pk", defaultMessage: "Start from…" })}
        lede={
          noKey
            ? intl.formatMessage(
                /* i18n: Text under “Start from…” when no AI key is connected for the assistant. The text between <link>
                   and </link> is a link to App settings where the key is added; “it” is the assistant. For someone
                   whose role can't open App settings, the link is replaced by “Ask an owner to connect it.”. */
                { id: "fpupf02i", defaultMessage: "The assistant isn’t connected, so the starter opens as it is. <link>Connect it</link>" },
                {
                  link: (chunks) => (
                    <SettingsLink
                      route="PUT /api/secrets/:name"
                      to="/settings#assistant"
                      className="g-link"
                      fallback={
                        /* i18n: Shown in place of the Connect it link, after “The assistant isn’t connected, so the starter opens as it is.”, for someone who can't connect it. “It” is the assistant; owner is a role. */ intl.formatMessage({
                          id: "gz3ui0lr",
                          defaultMessage: "Ask an owner to connect it.",
                        })
                      }
                    >
                      {chunks}
                    </SettingsLink>
                  ),
                },
              )
            : /* i18n: Text under “Start from…” in the new-site steps. Starter is a glossary term. */ intl.formatMessage({ id: "c2dvkx2l", defaultMessage: "A starter is a complete site with sample pages. The assistant rewrites it for you." })
        }
      />
      {starters.loading ? (
        <div aria-busy="true" className="wizard-starters">
          <Skeleton height={96} />
        </div>
      ) : !starters.data ? (
        <ErrorState
          compact
          title={/* i18n: Error title in the new-site steps when the list of starters couldn't be loaded. */ intl.formatMessage({ id: "ywmid1dc", defaultMessage: "Couldn’t list the starters" })}
          error={starters.error}
          onRetry={() => void starters.refetch()}
        />
      ) : (
        <fieldset className="app-fieldset wizard-starters">
          <legend className="g-sr">{/* i18n: Screen reader name of the group of starters to choose from. Starter is a glossary term. */ intl.formatMessage({ id: "tb00jatx", defaultMessage: "Starter" })}</legend>
          {starters.data.map((starter) => (
            <label key={starter.id} className={cx("app-model wizard-starter", draft.starter === starter.id && "app-model--checked")}>
              <input type="radio" name="starter" className="app-model__radio" checked={draft.starter === starter.id} onChange={() => update({ starter: starter.id })} />
              <span className="app-model__text">
                <span className="app-model__name">{starter.name}</span>
                <span className="app-model__blurb">{starter.description}</span>
              </span>
              {starter.previewUrl ? <img className="wizard-starter__image" src={starter.previewUrl} alt="" /> : <span className="g-tag">{starter.framework}</span>}
            </label>
          ))}
        </fieldset>
      )}
      <label className={cx("app-model wizard-starter wizard-from-wp", draft.fromWordPress && "app-model--checked")}>
        <input type="checkbox" className="wizard-from-wp__check" checked={Boolean(draft.fromWordPress)} onChange={(event) => update({ fromWordPress: event.target.checked })} />
        <span className="app-model__text">
          <span className="app-model__name">
            {/* i18n: Checkbox under the starters in the new-site steps: the new site's content is brought over from a WordPress site. */ intl.formatMessage({ id: "z5g9sa4a", defaultMessage: "Start from my WordPress site" })}
          </span>
          <span className="app-model__blurb">
            {/* i18n: Text under “Start from my WordPress site”. The changes are checked in Proof before they are published. */ intl.formatMessage({
              id: "muz20uyz",
              defaultMessage: "The starter gives the design; your WordPress posts, pages and images are brought into it next, as changes you check before anything goes live.",
            })}
          </span>
        </span>
      </label>
    </>
  );
}

export function AboutStep({ draft, update, heading }: StepProps) {
  const intl = useIntl();
  const name = draft.name.trim();
  return (
    <>
      <Head
        heading={heading}
        title={
          name
            ? intl.formatMessage(
                // i18n: Heading of the new-site step that asks what the organization the site is for does. {name} is the site's name as typed.
                { id: "i4brtu1h", defaultMessage: "What does {name} do?" },
                { name },
              )
            : /* i18n: Heading of the new-site step that asks what the organization the site is for does, when the site has no name yet. */ intl.formatMessage({ id: "ebl81ryo", defaultMessage: "What does the organization do?" })
        }
        lede={/* i18n: Text under the heading of the new-site step that asks what the organization does. */ intl.formatMessage({ id: "g1lfoain", defaultMessage: "A few plain sentences are enough. The assistant writes every page from them." })}
      />
      <Field
        label={/* i18n: Label of the field where the organization the site is for is described, in the new-site steps. */ intl.formatMessage({ id: "vmodiih3", defaultMessage: "What it is and does" })}
        hint={/* i18n: Hint beside the “What it is and does” field in the new-site steps. */ intl.formatMessage({ id: "nrydm7xn", defaultMessage: "Who you are, what you offer, where" })}
      >
        <Textarea
          value={draft.description}
          onChange={(event) => update({ description: event.target.value })}
          rows={4}
          maxRows={10}
          placeholder={
            /* i18n: Placeholder of the “What it is and does” field: a sample description (“e.g.” is “for example”). */ intl.formatMessage({
              id: "kwo8irun",
              defaultMessage: "e.g. A family dental practice in the town centre, open six days a week, with early and late appointments.",
            })
          }
          data-autofocus
        />
      </Field>
      <Field
        label={/* i18n: Label of the field for whom the site is for, in the new-site steps. */ intl.formatMessage({ id: "go3ph217", defaultMessage: "Who it’s for" })}
        hint={/* i18n: Hint beside a field that may be left empty. Keep it short. */ intl.formatMessage({ id: "ie3jkqmb", defaultMessage: "Optional" })}
      >
        <Input
          value={draft.audience}
          onChange={(event) => update({ audience: event.target.value })}
          placeholder={/* i18n: Placeholder of the “Who it’s for” field: a sample audience (“e.g.” is “for example”). */ intl.formatMessage({ id: "zuj3e0hc", defaultMessage: "e.g. Families nearby looking for a new dentist" })}
        />
      </Field>
    </>
  );
}

export function StyleStep({ draft, update, heading }: StepProps) {
  const intl = useIntl();
  const [page, setPage] = useState("");
  const add = () => {
    update({ pages: addPage(draft.pages, page) });
    setPage("");
  };
  const color = isHexColor(draft.brandColor) ? draft.brandColor : DEFAULT_COLOR;
  return (
    <>
      <Head
        heading={heading}
        title={/* i18n: Heading of the new-site step for the site's tone of voice, pages and brand color. */ intl.formatMessage({ id: "pdvsi2jl", defaultMessage: "How should it sound and look?" })}
        lede={/* i18n: Text under “How should it sound and look?” in the new-site steps. */ intl.formatMessage({ id: "omihhova", defaultMessage: "Pick what fits; everything here can be changed later." })}
      />
      <Field label={/* i18n: Label of the row of tone choices (chips) in the new-site steps. */ intl.formatMessage({ id: "xmpfl0er", defaultMessage: "Tone of voice" })} group>
        <div className="g-quick-replies wizard-tones">
          {tones().map((tone) => (
            <button key={tone} type="button" className="g-chip" aria-pressed={draft.tone === tone} onClick={() => update({ tone: draft.tone === tone ? "" : tone })}>
              {draft.tone === tone ? <ProofMark kind="caret" tone="insert" /> : null}
              {tone}
            </button>
          ))}
        </div>
      </Field>
      <Field
        label={/* i18n: Label of the list of pages the new site should have, in the new-site steps. */ intl.formatMessage({ id: "xg01nlm6", defaultMessage: "Pages" })}
        group
        hint={intl.formatMessage(
          // i18n: Hint beside the list of pages in the new-site steps. {max} is the most pages a new site can start with (12).
          { id: "gx2re7hw", defaultMessage: "Up to {max}. Remove any you don’t need." },
          { max: MAX_PAGES },
        )}
      >
        <div className="wizard-pages">
          <ul className="wizard-pages__list" aria-label={/* i18n: Screen reader name of the list of pages the new site should have. */ intl.formatMessage({ id: "undsk0nu", defaultMessage: "Pages" })}>
            {draft.pages.map((name) => (
              <li key={name} className="wizard-page">
                <span>{name}</span>
                <IconButton
                  icon="close"
                  label={intl.formatMessage(
                    // i18n: Screen reader label of the button that takes a page off the list of pages for the new site. {page} is the page's name, such as About.
                    { id: "dj5na72g", defaultMessage: "Remove {page}" },
                    { page: name },
                  )}
                  size="sm"
                  tooltip={false}
                  onClick={() => update({ pages: draft.pages.filter((existing) => existing !== name) })}
                />
              </li>
            ))}
          </ul>
          <span className="wizard-pages__add">
            <Input
              size="sm"
              value={page}
              aria-label={/* i18n: Screen reader name of the field where another page for the new site is typed. */ intl.formatMessage({ id: "javr5yfl", defaultMessage: "Add a page" })}
              placeholder={/* i18n: Placeholder of the field where another page for the new site is typed. */ intl.formatMessage({ id: "ni2oxhmj", defaultMessage: "Add a page" })}
              onChange={(event) => setPage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add();
                }
              }}
            />
            <IconButton icon="plus" label={/* i18n: Button (an icon) that adds the page typed beside it to the new site's pages. */ intl.formatMessage({ id: "jgwfme8m", defaultMessage: "Add page" })} onClick={add} disabled={!page.trim()} />
          </span>
        </div>
      </Field>
      <Field
        label={/* i18n: Label of the new site's brand color field, in the new-site steps. */ intl.formatMessage({ id: "iax0cx10", defaultMessage: "Brand color" })}
        hint={/* i18n: Hint beside the Brand color field. #2F5D50 is a sample color code: keep it as it is. */ intl.formatMessage({ id: "xeikc57q", defaultMessage: "A hex value, like #2F5D50" })}
      >
        <span className="wizard-color">
          <input
            type="color"
            className="wizard-color__swatch"
            value={color}
            aria-label={/* i18n: Screen reader name of the color picker beside the Brand color field. */ intl.formatMessage({ id: "qb3nnsgg", defaultMessage: "Pick the brand color" })}
            onChange={(event) => update({ brandColor: event.target.value.toUpperCase() })}
          />
          <Input mono value={draft.brandColor} onChange={(event) => update({ brandColor: event.target.value })} maxLength={7} />
        </span>
      </Field>
      <Field
        label={/* i18n: Label of the last field in the new-site steps, for anything else the assistant should know. */ intl.formatMessage({ id: "ic7i3e13", defaultMessage: "Anything else" })}
        hint={/* i18n: Hint beside the “Anything else” field: what may go in it. */ intl.formatMessage({ id: "qb5n56d2", defaultMessage: "Optional: opening hours, things to avoid, a site you like" })}
      >
        <Textarea value={draft.notes} onChange={(event) => update({ notes: event.target.value })} rows={2} maxRows={6} />
      </Field>
    </>
  );
}

export function CreateStep({ draft, heading }: Omit<StepProps, "update">) {
  const intl = useIntl();
  return (
    <>
      <Head
        heading={heading}
        title={intl.formatMessage(
          // i18n: Heading of the last new-site step, above a summary of the brief. {name} is the site's name as typed.
          { id: "ghlu0912", defaultMessage: "Ready to create {name}." },
          { name: draft.name.trim() },
        )}
        lede={
          /* i18n: Text under “Ready to create {name}.”. Starter and brief are glossary terms; the preview is the site running beside the editor. */ intl.formatMessage({
            id: "db4cz5t4",
            defaultMessage: "The starter is copied, then the assistant builds the site from your brief while the preview fills in.",
          })
        }
      />
      <dl className="wizard-summary">
        <dt>{/* i18n: Label in the summary of the brief: what the organization is and does. Keep it short. */ intl.formatMessage({ id: "c28aendr", defaultMessage: "About" })}</dt>
        <dd>{draft.description.trim()}</dd>
        {draft.audience.trim() ? (
          <>
            <dt>{/* i18n: Label in the summary of the brief: whom the site is for. Keep it short. */ intl.formatMessage({ id: "bbkb8dl8", defaultMessage: "For" })}</dt>
            <dd>{draft.audience.trim()}</dd>
          </>
        ) : null}
        {draft.tone ? (
          <>
            <dt>{/* i18n: Label in the summary of the brief: the tone of voice chosen. Keep it short. */ intl.formatMessage({ id: "kp4j9h7y", defaultMessage: "Tone" })}</dt>
            <dd>{draft.tone}</dd>
          </>
        ) : null}
        <dt>{/* i18n: Label in the summary of the brief: the pages the site will have. Keep it short. */ intl.formatMessage({ id: "yns7c5ta", defaultMessage: "Pages" })}</dt>
        <dd>{joinWords(draft.pages)}</dd>
        {isHexColor(draft.brandColor) ? (
          <>
            <dt>{/* i18n: Label in the summary of the brief: the brand color. Keep it short. */ intl.formatMessage({ id: "tq3bbij7", defaultMessage: "Color" })}</dt>
            <dd className="wizard-summary__color">
              <span className="wizard-summary__swatch" style={{ background: draft.brandColor }} aria-hidden="true" />
              <span className="g-mono">{draft.brandColor}</span>
            </dd>
          </>
        ) : null}
      </dl>
    </>
  );
}
