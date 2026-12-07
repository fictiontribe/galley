import { useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useForm } from "@/features/content/form/context";
import { Button, Popover, SegmentedControl } from "@/ui";
import { PALETTE, type PaletteItem } from "../logic/fieldTypes";
import { readForm } from "../logic/json";
import { missingTracking, type Touch } from "../logic/tracking";
import { PALETTE_MIME } from "../canvas/useCanvasDrag";
import { useBuilder } from "./builderState";
import { useFieldActions } from "./useFieldActions";

function Tile({ item, onAdd }: { item: PaletteItem; onAdd: () => void }) {
  const intl = useIntl();
  const label = intl.formatMessage(item.label);
  const description = intl.formatMessage(item.description);
  return (
    <button
      type="button"
      className="kit-tile"
      draggable
      title={description}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "copy";
        event.dataTransfer.setData(PALETTE_MIME, item.kind);
        event.dataTransfer.setData("text/plain", label);
      }}
      onClick={onAdd}
    >
      <span className="kit-tile__glyph" aria-hidden="true">
        {item.glyph}
      </span>
      <span className="kit-tile__label">{label}</span>
      <span className="g-sr">
        .{" "}
        {/* i18n: Form builder: read by screen readers after a field type's name in the palette. {description} is the type's description, such as “A one-line answer”. */ intl.formatMessage(
          { id: "kj8ultes", defaultMessage: "{description}. Adds it below the selected field." },
          { description },
        )}
      </span>
    </button>
  );
}

function TrackingButton() {
  const intl = useIntl();
  const { store } = useForm();
  const actions = useFieldActions();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [touch, setTouch] = useState<Touch>("last");
  const missing = open ? missingTracking(readForm(store.getState().data).fields, touch) : [];
  return (
    <>
      <Button ref={anchor} size="sm" variant="secondary" block onClick={() => setOpen(true)} aria-expanded={open}>
        {/* i18n: Form builder palette, under Shortcuts: opens a popover that adds hidden fields for campaign codes (UTM) and pages. Short. */ intl.formatMessage({ id: "papg0mof", defaultMessage: "Tracking fields" })}
      </Button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="right-start"
        // i18n: Form builder: screen reader label of the popover that adds tracking fields.
        aria-label={intl.formatMessage({ id: "jd8r8qj0", defaultMessage: "Tracking fields" })}
        className="kit-pop"
      >
        <p className="kit-pop__title">{/* i18n: Form builder: title of the popover that adds tracking fields. */ intl.formatMessage({ id: "emaa7wwm", defaultMessage: "Add tracking fields" })}</p>
        <p className="kit-pop__body">
          {/* i18n: Form builder, Add tracking fields: what they are. UTM is the name of the campaign codes in page addresses (utm_source…). */ intl.formatMessage({
            id: "x2bgqdqm",
            defaultMessage: "Hidden fields for the five campaign codes (UTM), the page the form was sent from, and the page before it.",
          })}
        </p>
        <SegmentedControl
          // i18n: Form builder, Add tracking fields: label of the choice between the visitor's latest and first visit.
          label={intl.formatMessage({ id: "qr44r2zy", defaultMessage: "Which visit the campaign codes come from" })}
          options={[
            { value: "last", label: /* i18n: Form builder, Add tracking fields: take the campaign codes from the visit when the form was sent. Short (a segmented control). */ intl.formatMessage({ id: "f24tnhyu", defaultMessage: "Latest visit" }) },
            { value: "first", label: /* i18n: Form builder, Add tracking fields: take the campaign codes from the visitor's first visit. Short (a segmented control). */ intl.formatMessage({ id: "qa1t9ec6", defaultMessage: "First visit" }) },
          ]}
          value={touch}
          onChange={setTouch}
        />
        <p className="kit-pop__body g-muted">
          {touch === "first"
            ? /* i18n: Form builder, Add tracking fields: under the choice when First visit is chosen. */ intl.formatMessage({ id: "r9n2tw1l", defaultMessage: "The codes from the visitor’s first arrival, even weeks before." })
            : /* i18n: Form builder, Add tracking fields: under the choice when Latest visit is chosen. */ intl.formatMessage({ id: "mxhyecpq", defaultMessage: "The codes from the visit when the form was sent." })}
        </p>
        <div className="kit-pop__actions">
          <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>
            {/* i18n: Form builder, Add tracking fields: closes the popover without adding anything. */ intl.formatMessage({ id: "qiuvh158", defaultMessage: "Not now" })}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={missing.length === 0}
            onClick={() => {
              actions.addMany(missing, /* i18n: Toast title after adding tracking fields to a form. */ intl.formatMessage({ id: "ejzpyuky", defaultMessage: "Tracking fields added" }));
              setOpen(false);
            }}
          >
            {missing.length === 0
              ? /* i18n: Form builder, Add tracking fields: the button, disabled, when the form has every tracking field already. */ intl.formatMessage({ id: "g4xx8eq6", defaultMessage: "Already added" })
              : /* i18n: Form builder, Add tracking fields: the button that adds the tracking fields the form doesn't have yet. */ intl.formatMessage(
                  { id: "egq5mqrg", defaultMessage: "{count, plural, one {Add # field} other {Add # fields}}" },
                  { count: missing.length },
                )}
          </Button>
        </div>
      </Popover>
    </>
  );
}

/** Field types to drag onto the canvas or click in (below the selected field, or at the end). */
export function Palette() {
  const intl = useIntl();
  const { store } = useForm();
  const actions = useFieldActions();
  const selected = useBuilder((s) => s.selected);
  const add = (item: PaletteItem) => {
    const fields = readForm(store.getState().data).fields;
    const at = selected ? fields.findIndex((field) => field.id === selected) : -1;
    actions.add(item.kind, at >= 0 ? at + 1 : undefined);
  };
  return (
    <nav className="kit-palette" aria-label={/* i18n: Form builder: screen reader label of the palette of field types to add. */ intl.formatMessage({ id: "kllt6ths", defaultMessage: "Field types" })}>
      <p className="g-eyebrow kit-palette__label">{/* i18n: Form builder palette: heading over the field types (Text, Email, Choice…). Short. */ intl.formatMessage({ id: "ghbuw0d7", defaultMessage: "Fields" })}</p>
      <div className="kit-palette__tiles">
        {PALETTE.filter((item) => item.group === "fields").map((item) => (
          <Tile key={item.kind} item={item} onAdd={() => add(item)} />
        ))}
      </div>
      <p className="g-eyebrow kit-palette__label">{/* i18n: Form builder palette: heading over what isn't a field (a heading, a line of explanation). Short. */ intl.formatMessage({ id: "pvaqgl7a", defaultMessage: "Layout" })}</p>
      <div className="kit-palette__tiles">
        {PALETTE.filter((item) => item.group === "layout").map((item) => (
          <Tile key={`layout-${item.kind}`} item={item} onAdd={() => add(item)} />
        ))}
      </div>
      <p className="g-eyebrow kit-palette__label">{/* i18n: Form builder palette: heading over ready-made sets of fields (Tracking fields). Short. */ intl.formatMessage({ id: "bpivnhwj", defaultMessage: "Shortcuts" })}</p>
      <TrackingButton />
    </nav>
  );
}
