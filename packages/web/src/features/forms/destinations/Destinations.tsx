import { useRef } from "react";
import { useIntl } from "react-intl";
import { BUILTIN_PLUGIN, useSiteCatalog } from "@/features/plugins/catalog";
import { insertOp } from "@/features/content/form/ops";
import { planMove, planRemove } from "@/features/content/fields/items/listPlan";
import { useFormValue } from "@/features/content/form/context";
import { notify } from "@/lib/stores/toasts";
import { Button, EmptyState, Menu, type MenuItem } from "@/ui";
import { toJson } from "../logic/json";
import { providerName } from "../logic/providers";
import { AREA_MARKS } from "../logic/marks";
import { useEdits, useFormDoc } from "../file/hooks";
import { useChangeMarks } from "../file/KitFile";
import { useListDrag } from "../file/useListDrag";
import { DestinationCard } from "./DestinationCard";

const PATH = ["destinations"];

/** "Where it goes": every destination receives the submission; the first decides success. */
export function Destinations({ siteId, formId }: { siteId: string; formId: string }) {
  const intl = useIntl();
  const form = useFormDoc();
  const edits = useEdits();
  const raw = useFormValue(PATH);
  const marks = useChangeMarks();
  const scroller = useRef<HTMLDivElement>(null);
  const list = Array.isArray(raw) ? raw : [];
  const move = (from: number, to: number) => {
    const plan = planMove(PATH, list.length, from, to);
    if (plan) edits.apply(...plan.ops);
  };
  const drag = useListDrag(scroller, move);
  const remove = (index: number) => {
    const plan = planRemove(PATH, list, index);
    if (!plan) return;
    const provider = form.destinations[index]?.provider;
    edits.apply(...plan.ops);
    notify({
      tone: "neutral",
      title:
        provider === undefined
          ? /* i18n: Forms: toast title after a destination is removed, when its name isn't known. */ intl.formatMessage({ id: "ybeakkx1", defaultMessage: "Destination removed" })
          : /* i18n: Forms: toast title after a destination is removed. {name} is its name, such as HubSpot or Inbox. */ intl.formatMessage({ id: "i1vr71zy", defaultMessage: "{name} removed" }, { name: providerName(provider) }),
      // i18n: Forms: under the toast title after a destination is removed.
      body: intl.formatMessage({ id: "cftc5ljp", defaultMessage: "Submissions won’t go there any more." }),
      action: { label: /* i18n: Forms: the toast's button that puts the removed destination back. Short. */ intl.formatMessage({ id: "dsfxgy1i", defaultMessage: "Undo" }), onClick: () => edits.apply(...plan.undo) },
      duration: 10000,
    });
  };
  const add = (provider: string) => edits.apply(insertOp(PATH, list.length, toJson({ provider, settings: {} })));
  // Every destination active for the site — the built-in ones and those plugins add, marked with the plugin's name.
  const catalog = useSiteCatalog(siteId);
  const items: MenuItem[] = catalog.formProviders.map((provider) => ({
    id: provider.id,
    label: provider.plugin === BUILTIN_PLUGIN ? providerName(provider.id) : provider.name,
    description:
      provider.plugin === BUILTIN_PLUGIN
        ? provider.description
        : /* i18n: Forms, Add a destination menu: under a destination a plugin adds. {plugin} is the plugin's name; {description} is the plugin's own line about the destination. */ intl.formatMessage(
            { id: "lrpo76b3", defaultMessage: "From the plugin {plugin}. {description}" },
            { plugin: catalog.nameOf(provider.plugin), description: provider.description },
          ),
    onSelect: () => add(provider.id),
  }));

  // In the header the button sits at the column's right edge: the menu hangs from that edge so it stays in the column.
  const addButton = (placement: "bottom-start" | "bottom-end") => (
    <Menu
      // i18n: Forms: screen reader label of the menu of destinations to add.
      label={intl.formatMessage({ id: "st0laejn", defaultMessage: "Destinations" })}
      items={items}
      placement={placement}
      trigger={(props) => (
        <button {...props} type="button" className="g-btn g-btn--secondary g-btn--sm">
          {/* i18n: Forms, Where it goes: button that opens the menu of destinations to add. */ intl.formatMessage({ id: "xavr18y7", defaultMessage: "Add a destination" })}
        </button>
      )}
    />
  );

  return (
    <div className="kit-tab-body" ref={scroller}>
      <div className="kit-tab-body__inner">
        <header className="kit-tab-head">
          <div>
            <h2 className="app-section__title">{/* i18n: Forms: heading of the form builder's tab for where submissions are sent (the destinations). */ intl.formatMessage({ id: "rlsy9pyb", defaultMessage: "Where it goes" })}</h2>
            <p className="kit-tab-head__lede">
              {/* i18n: Forms, Where it goes: under the heading. */ intl.formatMessage({ id: "j6advptd", defaultMessage: "Each submission goes to every destination below, in order. The first is the main one." })}
            </p>
          </div>
          {form.destinations.length > 0 ? addButton("bottom-end") : null}
        </header>
        {form.destinations.length === 0 ? (
          <EmptyState
            compact
            // i18n: Forms, Where it goes: title when the form has no destination.
            title={intl.formatMessage({ id: "wa3q7rki", defaultMessage: "Submissions don’t go anywhere yet." })}
            // i18n: Forms, Where it goes: under “Submissions don’t go anywhere yet.”.
            body={intl.formatMessage({ id: "tojy8sln", defaultMessage: "Add the inbox to keep them in this app, or send them to your CRM." })}
            actions={
              <>
                <Button variant="secondary" size="sm" onClick={() => add("galley")}>
                  {/* i18n: Forms, Where it goes: button that adds the Inbox as the form's destination. */ intl.formatMessage({ id: "tqbvqznv", defaultMessage: "Use the inbox" })}
                </Button>
                {addButton("bottom-start")}
              </>
            }
          />
        ) : (
          <div className="kit-dests">
            {form.destinations.map((destination, index) => (
              <DestinationCard
                key={`${index}-${destination.provider}`}
                siteId={siteId}
                formId={formId}
                hasInbox={form.destinations.some((candidate) => candidate.provider === "galley")}
                index={index}
                total={form.destinations.length}
                destination={destination}
                fields={form.fields}
                drag={drag}
                flashed={marks.has(AREA_MARKS.destinations)}
                onMove={move}
                onRemove={remove}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
