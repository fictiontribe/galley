import { useRef, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import type { FormDestination, FormField } from "@galley/core/kit";
import { FormIcon } from "@/ui/form/FormIcon";
import { ToolButton } from "@/ui/form/ToolButton";
import { useMeta } from "@/lib/stores/meta";
import { CaptureReachNote } from "@/features/inbox/ReachNote";
import { BoundToggle } from "../file/Bound";
import { Badge, IconButton, ProofMark, cx } from "@/ui";
import { settingText } from "../logic/json";
import { providerInfo, providerName } from "../logic/providers";
import { inactiveKindLine } from "@/features/plugins/catalog";
import { settingsReady } from "../logic/settings";
import { ConditionEditor } from "../inspector/ConditionEditor";
import { Mark, providerMark } from "../file/Mark";
import type { ListDrag } from "../file/useListDrag";
import { ConstantsList } from "./ConstantsList";
import { ImportFields } from "./ImportFields";
import { MappingTable } from "./MappingTable";
import { ProviderSettings } from "./ProviderSettings";
import { SettingsLink } from "@/features/accounts/SettingsLink";

export interface DestinationCardProps {
  siteId: string;
  formId: string;
  /** Whether the form also sends to the inbox (server-side forwarding needs it). */
  hasInbox: boolean;
  index: number;
  total: number;
  destination: FormDestination;
  fields: readonly FormField[];
  drag: ListDrag;
  flashed: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}

/**
 * Where inbox submissions appear, and the link to them. Whether visitors can
 * reach the inbox at all is the inbox feature's own note (`CaptureReachNote`).
 */
function InboxNote({ siteId, formId, destination }: { siteId: string; formId: string; destination: FormDestination }) {
  const intl = useIntl();
  const custom = settingText(destination.settings.endpoint).trim();
  return (
    <div className="kit-inbox-note">
      <p className="g-margin-note kit-note">
        <ProofMark kind="reg" />
        <span>
          {custom
            ? /* i18n: Forms, the Inbox destination: a note when the form sends to its own capture address, set in the destination's settings above. */ intl.formatMessage({
                id: "lwvqnm96",
                defaultMessage: "Submissions go to the capture address above, and appear in this app’s inbox for the site.",
              })
            : /* i18n: Forms, the Inbox destination: a note of where submissions are kept. */ intl.formatMessage({ id: "wrm2awv3", defaultMessage: "Submissions appear in this app’s inbox for the site." })}{" "}
          <SettingsLink route="GET /api/sites/:siteId/inbox" className="g-link" to={`/sites/${siteId}/inbox?form=${encodeURIComponent(formId)}`} fallback={null}>
            {/* i18n: Forms, the Inbox destination: a link after the note, to this form's submissions in the Inbox. */ intl.formatMessage({ id: "gcnizoa4", defaultMessage: "See submissions" })}
          </SettingsLink>
        </span>
      </p>
      {custom ? null : <CaptureReachNote siteId={siteId} />}
    </div>
  );
}

/** "Send from this app": a webhook forwarded by the server after capture, so a secret in it never reaches the page. */
function ServerSideToggle({ index, destination, hasInbox }: { index: number; destination: FormDestination; hasInbox: boolean }) {
  const intl = useIntl();
  const product = useMeta((s) => s.meta?.brand.productName);
  const named = product === undefined ? "no" : "yes";
  const on = destination.settings.serverSide === true;
  if (!hasInbox && !on) return null;
  return (
    <div className="kit-insp__group">
      <BoundToggle
        path={["destinations", index, "settings", "serverSide"]}
        // i18n: Forms, a Webhook destination: a switch. {named} is yes when {product}, this app's name (it can be white-labelled), is known, and no while it loads.
        label={intl.formatMessage({ id: "b2casnka", defaultMessage: "{named, select, yes {Send from {product}, not from the visitor’s browser} other {Send from this app, not from the visitor’s browser}}" }, { named, product })}
        // i18n: Forms, a Webhook destination: under the switch that sends from the server. The capture settings are the Inbox's Capture settings dialog. {syntax} is how a secret is put into the address ({{secret:name}}): keep it as it is.
        description={intl.formatMessage(
          { id: "eba84xuj", defaultMessage: "For an address that carries a secret. It’s sent once the submission is stored in the inbox, and tried again if it fails. Put a secret kept in the inbox’s capture settings into the address as {syntax}." },
          { syntax: "{{secret:name}}" },
        )}
      />
      {on && !hasInbox ? (
        <p className="g-margin-note kit-note kit-note--warning" role="status">
          <ProofMark kind="bang" />
          <span>
            {/* i18n: Forms, a Webhook destination: a warning when it sends from the server but the form doesn't also send to the Inbox. {named} is yes when {product}, this app's name (it can be white-labelled), is known, and no while it loads. */ intl.formatMessage(
              {
                id: "x203sk1l",
                defaultMessage:
                  "{named, select, yes {This only sends when the form also sends to the inbox — that’s how the answers reach {product}. Add the Inbox as a destination, or switch this off.} other {This only sends when the form also sends to the inbox — that’s how the answers reach this app. Add the Inbox as a destination, or switch this off.}}",
              },
              { named, product },
            )}
          </span>
        </p>
      ) : null}
    </div>
  );
}

/** One destination: its provider's settings, the field mapping, fixed values, and an optional condition. */
export function DestinationCard({ siteId, formId, hasInbox, index, total, destination, fields, drag, flashed, onMove, onRemove }: DestinationCardProps) {
  const intl = useIntl();
  const card = useRef<HTMLElement>(null);
  const info = providerInfo(destination.provider);
  const name = providerName(destination.provider);
  const path = ["destinations", index];
  const onKey = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const to = index + (event.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < total) onMove(index, to);
  };
  const ready = info ? settingsReady(info.settings, destination.settings) : true;
  return (
    <section ref={card} className={cx("g-block kit-dest", flashed && "kit-dest--flash")} aria-labelledby={`dest-${index}-title`} {...drag.card(index)}>
      <header className="g-block__head kit-dest__head" onKeyDown={onKey}>
        <span className="kit-dest__grip" title={/* i18n: Forms: tooltip of a destination's grip, dragged to change the order of the destinations. */ intl.formatMessage({ id: "zhe3ambe", defaultMessage: "Drag to change the order" })} aria-hidden="true" {...drag.grip(index, () => card.current)}>
          <FormIcon name="grip" />
        </span>
        <Mark text={providerMark(destination.provider)} />
        <span className="kit-dest__titles">
          <span id={`dest-${index}-title`} className="kit-dest__name">
            {name}
          </span>
          <span className="kit-dest__description">{info?.description ?? inactiveKindLine(destination.provider)}</span>
        </span>
        {index === 0 ? (
          <Badge tone="accent" mark={null}>
            {/* i18n: Forms: badge on the first destination, the one whose answer decides whether the visitor sees the thank-you or the error. Short. */ intl.formatMessage({ id: "zs2i2fm1", defaultMessage: "Main" })}
          </Badge>
        ) : (
          <Badge tone="neutral" mark={null}>
            {/* i18n: Forms: badge on every destination after the first, which also receive each submission. Short. */ intl.formatMessage({ id: "kx8hvfic", defaultMessage: "Also" })}
          </Badge>
        )}
        <span className="kit-dest__tools">
          <ToolButton icon="arrow-up" label={/* i18n: Forms: button that moves a destination up. {name} is its name, such as HubSpot or Inbox. */ intl.formatMessage({ id: "n7bohdxd", defaultMessage: "Move {name} up" }, { name })} aria-keyshortcuts="Alt+ArrowUp" disabled={index === 0} onClick={() => onMove(index, index - 1)} />
          <ToolButton icon="arrow-down" label={/* i18n: Forms: button that moves a destination down. {name} is its name, such as HubSpot or Inbox. */ intl.formatMessage({ id: "frf6ggzk", defaultMessage: "Move {name} down" }, { name })} aria-keyshortcuts="Alt+ArrowDown" disabled={index === total - 1} onClick={() => onMove(index, index + 1)} />
          <IconButton icon="trash" label={/* i18n: Forms: button that removes a destination. {name} is its name, such as HubSpot or Inbox. */ intl.formatMessage({ id: "mey2dexp", defaultMessage: "Remove {name}" }, { name })} onClick={() => onRemove(index)} />
        </span>
      </header>
      <div className="g-block__body kit-dest__body">
        {index === 0 ? (
          <p className="g-hint">
            {/* i18n: Forms: under the first destination. */ intl.formatMessage({ id: "u6wl5ihd", defaultMessage: "The main destination decides whether the visitor sees the thank-you or the error." })}
          </p>
        ) : null}
        {info && info.settings.length > 0 ? <ProviderSettings path={[...path, "settings"]} specs={info.settings} values={destination.settings} /> : null}
        {info?.docsUrl ? (
          <a className="g-link kit-dest__docs" href={info.docsUrl} target="_blank" rel="noreferrer">
            {/* i18n: Forms: a link under a destination's settings to the provider's help on where to find them. {name} is the provider, such as HubSpot. */ intl.formatMessage({ id: "flsjedbu", defaultMessage: "Where to find these in {name}" }, { name })}
          </a>
        ) : null}
        {destination.provider === "galley" ? <InboxNote siteId={siteId} formId={formId} destination={destination} /> : null}
        {destination.provider === "webhook" ? <ServerSideToggle index={index} destination={destination} hasInbox={hasInbox} /> : null}
        {info?.canImportFields ? <ImportFields siteId={siteId} index={index} destination={destination} fields={fields} providerName={name} ready={ready} /> : null}
        <h4 className="kit-dest__section">{/* i18n: Forms: heading in a destination over the table of the name each field is sent under. */ intl.formatMessage({ id: "fecrlxl8", defaultMessage: "Field names" })}</h4>
        <MappingTable index={index} destination={destination} fields={fields} providerName={name} />
        <ConstantsList index={index} provider={destination.provider} constants={destination.constants ?? {}} providerName={name} />
        {index > 0 || destination.when ? (
          <ConditionEditor
            path={[...path, "when"]}
            rule={destination.when}
            fields={fields}
            selfId={null}
            allowNot={false}
            // i18n: Forms: label over a destination's condition, which limits it to some submissions.
            label={intl.formatMessage({ id: "t1r6onjp", defaultMessage: "Only when…" })}
            // i18n: Forms: button that adds a condition to a destination.
            addLabel={intl.formatMessage({ id: "wucjzlhb", defaultMessage: "Send only for some answers" })}
            // i18n: Forms: hint under a destination's condition. {name} is the destination's name, such as HubSpot or Inbox.
            hint={intl.formatMessage({ id: "wkddj2ju", defaultMessage: "Send to {name} only when a field has a given answer." }, { name })}
          />
        ) : null}
      </div>
    </section>
  );
}
