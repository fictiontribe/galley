import { useCallback, useEffect, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import { ArrangePanelAdditions } from "@/additions/places";
import { blockTypeOf } from "@/features/content/form/summary";
import { useStoredState } from "@/features/preview/useStoredState";
import { useMeta } from "@/lib/stores/meta";
import { Button, IconButton, ProofMark, Spinner } from "@/ui";
import { Icon } from "@/ui/Icon";
import { positionOf } from "./model";
import { PaletteList } from "./PaletteList";
import { SectionOptions } from "./SectionOptions";
import type { ArrangeController, Decline } from "./useArrange";
import type { PageFailure } from "./usePageFailure";

const NARROW_PX = 760;

/** Whether the preview pane is too narrow to give the panel its own column. */
function useNarrow(): boolean {
  const subscribe = useCallback((notify: () => void) => {
    const pane = document.querySelector(".preview");
    if (!pane || typeof ResizeObserver === "undefined") return () => undefined;
    const observer = new ResizeObserver(notify);
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  return useSyncExternalStore(subscribe, () => (document.querySelector(".preview")?.getBoundingClientRect().width ?? 1000) < NARROW_PX);
}

export interface ArrangePanelProps {
  siteId: string;
  arrange: ArrangeController;
  /** Show the form (for a page that can't be arranged on the page). */
  onShowForm?: () => void;
  /** The proposed page couldn't be drawn (the pane works this out, and shows it over the page too). */
  failure?: PageFailure | null;
}

function Details({ text }: { text: string | null }) {
  const intl = useIntl();
  return text ? (
    <details className="app-details builder-note__detail">
      <summary>{/* i18n: Fold-out in the Arrange panel's note holding the technical reason (the page's or the overlay's own words). */ intl.formatMessage({ id: "iyyez2fv", defaultMessage: "Technical details" })}</summary>
      <p className="g-mono">{text}</p>
    </details>
  ) : null;
}

/** A page that couldn't be drawn: what happened, the change it began with, and the way back. */
export function FailedNote({ failure }: { failure: PageFailure }) {
  const intl = useIntl();
  return (
    <div className="builder-note" role="alert">
      <p className="builder-note__title">
        <ProofMark kind="bang" />
        <span>{failure.words.title}</span>
      </p>
      <p>{failure.words.body}</p>
      {failure.undo || failure.undoing || failure.showForm ? (
        <div className="builder-note__actions">
          {failure.undo || failure.undoing ? (
            <Button size="sm" variant="secondary" onClick={failure.undo ?? undefined} disabled={failure.undoing}>
              {failure.undoing
                ? /* i18n: The Undo button in the Arrange panel, for a page that couldn't be drawn, while the undo works. Short. */ intl.formatMessage({ id: "mw7qoo9f", defaultMessage: "Undoing…" })
                : /* i18n: Button in the Arrange panel for a page that couldn't be drawn: takes back the change it stopped drawing after. Short. */ intl.formatMessage({ id: "bnjxs883", defaultMessage: "Undo" })}
            </Button>
          ) : null}
          {failure.showForm ? (
            <Button size="sm" variant="secondary" onClick={failure.showForm}>
              {/* i18n: Button in the Arrange panel for a page that couldn't be drawn: shows the page's form beside the preview. Short. */ intl.formatMessage({ id: "xhuvfrm1", defaultMessage: "Show the form" })}
            </Button>
          ) : null}
        </div>
      ) : null}
      <Details text={failure.detail} />
    </div>
  );
}

function Declined({ decline, docsUrl, onShowForm }: { decline: Decline; docsUrl: string; onShowForm?: () => void }) {
  const intl = useIntl();
  const unavailable = decline.kind === "unavailable";
  return (
    <div className="builder-note" role="note">
      <p className="builder-note__title">
        {unavailable ? <Spinner label={/* i18n: Screen reader name of the spinner in the Arrange panel while the site's preview doesn't answer. */ intl.formatMessage({ id: "favdsf9i", defaultMessage: "Waiting for the preview" })} /> : <ProofMark kind="bang" />}
        <span>{decline.words.title}</span>
      </p>
      <p>{decline.words.body}</p>
      {!unavailable ? (
        <div className="builder-note__actions">
          {onShowForm ? (
            <Button size="sm" variant="secondary" onClick={onShowForm}>
              {/* i18n: Button in the Arrange panel when the page can't be arranged: shows the page's form beside the preview. Short. */ intl.formatMessage({ id: "g87xw1pr", defaultMessage: "Show the form" })}
            </Button>
          ) : null}
          {/* The markers are the fix only when the page drew and has none. */}
          {decline.kind === "unmarked" ? (
            <a className="g-link builder-note__link" href={`${docsUrl.replace(/\/+$/, "")}/visual-builder/`} target="_blank" rel="noopener noreferrer">
              {/* i18n: Link in the Arrange panel to the documentation on marking a site's sections for Arrange; opens in a new tab. */ intl.formatMessage({ id: "lofwg10c", defaultMessage: "How a site marks its sections" })} <Icon name="external" size={12} />
            </a>
          ) : null}
        </div>
      ) : null}
      <Details text={decline.reason} />
    </div>
  );
}

/**
 * The Arrange panel beside the page: what the page builder found, the
 * selected section's options, and the palette of section types to drag onto
 * the page (or pick, then place).
 */
export function ArrangePanel({ siteId, arrange, onShowForm, failure = null }: ArrangePanelProps) {
  const intl = useIntl();
  // A narrow preview keeps the page in view: the panel starts as a rail there and floats over the page when opened.
  const narrow = useNarrow();
  const [wideCollapsed, setWideCollapsed] = useStoredState<boolean>("galley.arrange.collapsed", false);
  const [narrowOpen, setNarrowOpen] = useState(false);
  const collapsed = narrow ? !narrowOpen : wideCollapsed;
  const setCollapsed = useCallback((value: boolean) => (narrow ? setNarrowOpen(!value) : setWideCollapsed(value)), [narrow, setWideCollapsed]);
  const docsUrl = useMeta((s) => s.meta?.brand.docsUrl) ?? "https://galley.fictiontribe.com/docs";
  const { status, selected, placing, target, editable, fields } = arrange;
  const [searchToken, setSearchToken] = useState(0);

  // A ＋ on the page: open the palette for that place.
  useEffect(() => {
    if (!target) return;
    setCollapsed(false);
    setSearchToken(Date.now());
  }, [target, setCollapsed]);
  useEffect(() => {
    if (arrange.optionsToken) setCollapsed(false);
  }, [arrange.optionsToken, setCollapsed]);

  const field = selected?.field ?? fields[0] ?? null;
  const labels = field ? arrange.labelsOf(field.key) : [];
  const blocks = field?.blocks ?? [];
  const decline = arrange.decline;
  const mapped = status.status === "mapped" && !decline && !failure;
  const block = selected ? blockTypeOf(selected.item, selected.field) : undefined;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    if (placing) {
      event.stopPropagation();
      arrange.stopPlacing();
    } else if (target) {
      event.stopPropagation();
      arrange.setTarget(null);
    }
  };

  // i18n: Screen reader name of the Arrange panel beside the preview. Arrange is the preview's tool for moving, adding and removing sections.
  const panelName = intl.formatMessage({ id: "wgqjcw1e", defaultMessage: "Arrange" });
  // i18n: Button and heading in the Arrange panel: add a section to the page. Short.
  const addLabel = intl.formatMessage({ id: "dj1sezbc", defaultMessage: "Add a section" });

  if (collapsed) {
    return (
      <aside className="builder-panel builder-panel--rail" aria-label={panelName}>
        <IconButton icon="panel-left" label={/* i18n: Tooltip of the button that opens the folded Arrange panel. */ intl.formatMessage({ id: "uwgyyw10", defaultMessage: "Show the Arrange panel" })} tooltipSide="right" onClick={() => setCollapsed(false)} />
        <IconButton
          icon="plus"
          label={addLabel}
          tooltipSide="right"
          disabled={!mapped || !editable}
          onClick={() => {
            setCollapsed(false);
            setSearchToken(Date.now());
          }}
        />
      </aside>
    );
  }

  return (
    <aside className="builder-panel" aria-label={panelName} onKeyDown={onKeyDown}>
      <div className="builder-panel__head">
        <span className="g-eyebrow">{/* i18n: Heading of the Arrange panel beside the preview. A feature name. Short. */ intl.formatMessage({ id: "rtaiw100", defaultMessage: "Arrange" })}</span>
        <span className="g-hint builder-panel__count">
          {field ? /* i18n: Beside the Arrange panel's heading: how many sections the page has. Short. */ intl.formatMessage({ id: "jv3f5lwp", defaultMessage: "{count, plural, one {# section} other {# sections}}" }, { count: labels.length }) : ""}
        </span>
        <span className="g-toolbar__spacer" />
        <IconButton icon="panel-left" label={/* i18n: Tooltip of the button that folds the Arrange panel away. */ intl.formatMessage({ id: "wiqvgxn0", defaultMessage: "Hide the Arrange panel" })} tooltipSide="bottom" onClick={() => setCollapsed(true)} />
      </div>
      <div className="builder-panel__body">
        {failure ? (
          <FailedNote failure={failure} />
        ) : decline ? (
          <Declined decline={decline} docsUrl={docsUrl} onShowForm={onShowForm} />
        ) : status.status === "loading" || (status.status === "waiting" && !mapped) ? (
          <p className="builder-panel__status" aria-busy="true">
            <Spinner label={/* i18n: Screen reader name of the spinner in the Arrange panel while it finds the page's sections. */ intl.formatMessage({ id: "jq5uisn2", defaultMessage: "Working" })} />
            <span>{/* i18n: In the Arrange panel while the page's sections are matched to its content. */ intl.formatMessage({ id: "jytaqwv3", defaultMessage: "Finding the sections on the page…" })}</span>
          </p>
        ) : !editable ? (
          <p className="builder-panel__hint">
            {/* i18n: In the Arrange panel when the page may not be changed here (it was deleted, or the person's role may not). */ intl.formatMessage({ id: "rxu54iu1", defaultMessage: "This page can’t be changed here, so its sections stay where they are." })}
          </p>
        ) : !selected ? (
          <p className="builder-panel__hint">
            {/* i18n: In the Arrange panel before a section is selected. ＋ is the add button drawn between sections on the page. */ intl.formatMessage({
              id: "bnoxmhsc",
              defaultMessage: "Click a section on the page to select it. Drag it by its handle to move it, or use ＋ between sections to add one.",
            })}
          </p>
        ) : null}

        {mapped && field && arrange.entry ? <ArrangePanelAdditions siteId={siteId} entryPath={arrange.entry.path} fieldKey={field.key} labels={labels} /> : null}
        {mapped && selected && arrange.store ? (
          <section
            className="builder-panel__selected"
            aria-label={
              block
                ? /* i18n: Screen reader name of the Arrange panel's part for the selected section. {name} is its section type (“Hero”). */ intl.formatMessage({ id: "wx322hi2", defaultMessage: "{name}, selected" }, { name: block.label })
                : /* i18n: Screen reader name of the Arrange panel's part for the selected section, when its type is unknown. */ intl.formatMessage({ id: "tu52or7h", defaultMessage: "Section, selected" })
            }
          >
            <p className="g-eyebrow">
              {intl.formatMessage(
                /* i18n: Eyebrow over the selected section in the Arrange panel. {number} is its place on the page, {total} how many sections there are. Short. */
                { id: "j058ai70", defaultMessage: "Selected · {number} of {total}" },
                { number: selected.index + 1, total: labels.length },
              )}
            </p>
            <div className="builder-panel__title-row">
              <p className="builder-panel__title">{block?.label ?? labels[selected.index] ?? /* i18n: Title of the selected section in the Arrange panel when it has no name. */ intl.formatMessage({ id: "ojmuxu21", defaultMessage: "Section" })}</p>
              <Button size="sm" variant="secondary" onClick={() => arrange.editSection(selected.field.key, selected.index)}>
                {/* i18n: Button in the Arrange panel that opens the selected section's card in the page's form. Short. */ intl.formatMessage({ id: "salbfpw4", defaultMessage: "Edit content" })}
              </Button>
            </div>
            {editable ? (
              <>
                <p className="g-eyebrow builder-panel__sub">{/* i18n: Heading over the selected section's options (its switches and short choices) in the Arrange panel. Short. */ intl.formatMessage({ id: "pmkcl4k7", defaultMessage: "Options" })}</p>
                <SectionOptions store={arrange.store} fieldKey={selected.field.key} index={selected.index} item={selected.item} block={block} focusToken={arrange.optionsToken} />
              </>
            ) : null}
          </section>
        ) : null}

        {mapped && editable && field ? (
          <section className="builder-panel__add" aria-label={addLabel}>
            <p className="g-eyebrow builder-panel__sub">{addLabel}</p>
            {placing ? (
              <div className="builder-placing" role="status">
                <p>
                  {intl.formatMessage(
                    /* i18n: In the Arrange panel after a section type is picked; buttons follow. {name} is the section type (“Hero”). ＋ is the add line drawn between sections on the page. */
                    { id: "rli5gfp1", defaultMessage: "Choose where <strong>{name}</strong> goes: press a ＋ line on the page, or:" },
                    { name: placing.block.label, strong: (chunks) => <strong>{chunks}</strong> },
                  )}
                </p>
                <div className="builder-placing__actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      arrange.insertAt(placing.block, placing.field, labels.length);
                      arrange.stopPlacing();
                    }}
                  >
                    {/* i18n: Button in the Arrange panel: adds the picked section type at the end of the page. Short. */ intl.formatMessage({ id: "i968izxj", defaultMessage: "Add at the end" })}
                  </Button>
                  {selected ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        arrange.insertAt(placing.block, placing.field, selected.index + 1);
                        arrange.stopPlacing();
                      }}
                    >
                      {intl.formatMessage(
                        /* i18n: Button in the Arrange panel: adds the picked section type after the selected section. {name} is that section's label. Short. */
                        { id: "fxgwluqo", defaultMessage: "Add after “{name}”" },
                        { name: labels[selected.index] ?? "" },
                      )}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="quiet" onClick={arrange.stopPlacing}>
                    {/* i18n: Button in the Arrange panel that stops placing a picked section type. Short. */ intl.formatMessage({ id: "y4k6m6mu", defaultMessage: "Not now" })}
                  </Button>
                </div>
              </div>
            ) : target ? (
              <div className="builder-placing" role="status">
                <p>
                  {intl.formatMessage(
                    /* i18n: In the Arrange panel after a ＋ on the page was pressed; the palette of section types follows. {after} is the label of the section before that place. */
                    {
                      id: "hh0hobdg",
                      defaultMessage:
                        "Pick a section to add <strong>{place, select, empty {on this page} end {at the end of the page} top {at the top of the page} other {after “{after}”}}</strong>.",
                    },
                    { ...positionOf(labels, target.index), strong: (chunks) => <strong>{chunks}</strong> },
                  )}
                </p>
                <div className="builder-placing__actions">
                  <Button size="sm" variant="quiet" onClick={() => arrange.setTarget(null)}>
                    {/* i18n: Button in the Arrange panel that closes the choice of a section to add at a ＋ on the page. Short. */ intl.formatMessage({ id: "tlmed94g", defaultMessage: "Not now" })}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="builder-panel__hint">
                {/* i18n: In the Arrange panel above the palette of section types. */ intl.formatMessage({ id: "hybe94wm", defaultMessage: "Drag one onto the page, or pick one and then choose its place." })}
              </p>
            )}
            <PaletteList
              siteId={siteId}
              blocks={blocks}
              layout="rows"
              onPick={arrange.choose}
              onPress={arrange.beginDrag}
              current={placing?.block.type ?? null}
              focusToken={searchToken}
            />
          </section>
        ) : null}
      </div>
      <div className="g-sr" role="status">
        {arrange.note}
      </div>
    </aside>
  );
}
