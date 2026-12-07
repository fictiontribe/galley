import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { Finding, Measure } from "@galley/core/seo/types";
import { message } from "@/lib/intl";
import { useNameOf } from "@/lib/names";
import { useSite } from "@/lib/stores/site";
import { Badge, Button, buttonClass, Icon } from "@/ui";
import { editorLink, kindLabel, pageName, SEVERITY, WRITE_LABEL } from "./logic";
import { ResultPreview } from "./ResultPreview";

export interface FindingRowProps {
  finding: Finding;
  siteId: string;
  /** The assistant has a key, so "Write it for me" can run. */
  connected: boolean;
  fixing: boolean;
  onFix: (finding: Finding) => void;
  onWrite: (finding: Finding) => void;
  /** Leave out the page name (the editor panel is already on the page). */
  onPage?: boolean;
  /** The site's address, for title and description previews. */
  address?: string;
  description?: string;
}

const TITLE_CODES = new Set(["title-long", "title-brand-repeated", "title-short", "title-duplicate"]);

/** What a measure says after its label ("Estimated width in a desktop result"), by its unit. */
const MEASURED = {
  // i18n: Search & AI, in a finding's evidence: a width in pixels. {value} is the measured width; {limit} is the width past which it is flagged.
  px: message({ id: "fy74xgg0", defaultMessage: "{value, plural, other {# px}}, flagged past {limit, number}." }),
  // i18n: Search & AI, in a finding's evidence: a length in characters. {value} is the measured length; {limit} is the length past which it is flagged.
  characters: message({ id: "m6chj7e3", defaultMessage: "{value, plural, other {# characters}}, flagged past {limit, number}." }),
  // i18n: Search & AI, in a finding's evidence: a number of words. {value} is the measured count; {limit} is the count past which it is flagged.
  words: message({ id: "yza5cjtz", defaultMessage: "{value, plural, other {# words}}, flagged past {limit, number}." }),
  // i18n: Search & AI, in a finding's evidence: a file size in bytes. {value} is the measured size; {limit} is the size past which it is flagged.
  bytes: message({ id: "lpi20wei", defaultMessage: "{value, plural, other {# bytes}}, flagged past {limit, number}." }),
  // i18n: Search & AI, in a finding's evidence: an image file's width in pixels. {value} is the measured width; {limit} is the width past which it is flagged.
  "pixels wide": message({ id: "ik2fm0yq", defaultMessage: "{value, plural, other {# pixels wide}}, flagged past {limit, number}." }),
} satisfies Record<Measure["unit"], unknown>;

function Evidence({ finding, address, description }: { finding: Finding; address?: string; description?: string }) {
  const { evidence } = finding;
  const measure = evidence.measure;
  const name = useNameOf();
  const intl = useIntl();
  // i18n: Search & AI, a label before the value a finding is about (a title, an image file), and the screen reader label of a list of such values.
  const found = intl.formatMessage({ id: "mc76j619", defaultMessage: "Found" });

  return (
    <div className="seo-evidence">
      {TITLE_CODES.has(finding.code) && evidence.value && address ? (
        <ResultPreview compact title={evidence.value} address={address} {...(description !== undefined ? { description } : {})} />
      ) : evidence.value ? (
        <p className="seo-evidence__value">
          <span className="seo-evidence__label">{found}</span> <q className="g-mono">{evidence.value}</q>
        </p>
      ) : null}
      {evidence.values?.length ? (
        <ul className="seo-evidence__values" aria-label={found}>
          {evidence.values.map((value) => (
            <li key={value} className="g-mono">
              {value}
            </li>
          ))}
        </ul>
      ) : null}
      {measure ? (
        <p className="seo-evidence__measure">
          <span className="seo-evidence__label">{measure.label}</span> {intl.formatMessage(MEASURED[measure.unit], { value: measure.value, limit: measure.limit })} <span className="seo-evidence__reasoning">{measure.reasoning}</span>
        </p>
      ) : null}
      {/* "Would likely show as …" repeats the preview above it. */}
      {evidence.note && !(finding.code === "title-long" && address) ? <p className="seo-evidence__note">{evidence.note}</p> : null}
      {evidence.pages?.length ? (
        <p className="seo-evidence__pages">
          <span className="seo-evidence__label">
            {finding.code.endsWith("duplicate")
              ? /* i18n: Search & AI, a label before the other pages that have the same title or text as this one. */ intl.formatMessage({ id: "lc8g8cwl", defaultMessage: "Same as" })
              : /* i18n: Search & AI, a label before the pages a finding is about. */ intl.formatMessage({ id: "oejyp20r", defaultMessage: "Pages" })}
          </span>{" "}
          {evidence.pages.map((page, index) => (
            <span key={`${page.path ?? page.url}-${index}`}>
              {index > 0 ? ", " : ""}
              {name(page)}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/** One finding: what, where, why it matters and how sure that is, the evidence, and what can be done. */
export function FindingRow({ finding, siteId, connected, fixing, onFix, onWrite, onPage, address, description }: FindingRowProps) {
  const intl = useIntl();
  const severity = SEVERITY[finding.severity];
  const collections = useSite((s) => s.detail?.model.collections);
  const page = onPage ? null : pageName(finding, collections);

  return (
    <li className="seo-finding" data-severity={finding.severity}>
      <div className="seo-finding__head">
        <Badge tone={severity.tone}>{intl.formatMessage(severity.label)}</Badge>
        <span className="seo-finding__title">{finding.title}</span>
        {page ? <span className="seo-finding__page">{page}</span> : null}
      </div>
      <p className="seo-finding__why">
        {finding.why}{" "}
        <span className="seo-finding__kind" data-kind={finding.kind}>
          {finding.source ? (
            <a href={finding.source.url} target="_blank" rel="noreferrer" className="g-link">
              {kindLabel(finding)}
              <Icon name="external" size={12} />
            </a>
          ) : (
            kindLabel(finding)
          )}
        </span>
      </p>
      <Evidence finding={finding} {...(address ? { address } : {})} {...(description !== undefined ? { description } : {})} />
      {finding.fix || finding.write || finding.path ? (
        <div className="seo-finding__actions">
          {finding.fix ? (
            <Button size="sm" variant="secondary" icon="check" busy={fixing} busyLabel={/* i18n: Search & AI: a finding's fix button while the fix is being made. */ intl.formatMessage({ id: "bc2ea0mj", defaultMessage: "Fixing…" })} onClick={() => onFix(finding)} title={finding.fix.edits.map((edit) => edit.summary).join("\n")}>
              {finding.fix.label}
            </Button>
          ) : null}
          {finding.write && finding.path ? (
            <Button size="sm" variant="secondary" icon="chat" disabled={!connected} title={connected ? undefined : /* i18n: Tooltip on a Search & AI button that has the assistant write, when no assistant is connected. App settings is a screen. */ intl.formatMessage({ id: "cui6n27y", defaultMessage: "Connect the assistant in App settings first." })} onClick={() => onWrite(finding)}>
              {WRITE_LABEL[finding.write].one()}
            </Button>
          ) : null}
          {finding.path && !onPage ? (
            <Link className={buttonClass("quiet", "sm")} to={editorLink(siteId, finding.path)}>
              {/* i18n: Link on a Search & AI finding that opens the page in the editor. */ intl.formatMessage({ id: "fa12ar1a", defaultMessage: "Open the page" })}
            </Link>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
