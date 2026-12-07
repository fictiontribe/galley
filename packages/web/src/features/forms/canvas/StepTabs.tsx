import { useState, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import { useForm } from "@/features/content/form/context";
import { Button, Icon, Menu, cx, type MenuItem } from "@/ui";
import { addStepOps, removeStepOps, renameStepOps, stepCount } from "../logic/fieldOps";
import { readForm } from "../logic/json";
import { useEdits } from "../file/hooks";
import { useBuilder } from "../editor/builderState";

export interface StepTabsProps {
  titles: readonly string[];
  /** Fields on each step. */
  counts: readonly number[];
}

/** A multi-step form's steps, as tabs above the canvas: switch, add, rename, remove. */
export function StepTabs({ titles, counts }: StepTabsProps) {
  const intl = useIntl();
  const { store } = useForm();
  const edits = useEdits();
  const step = useBuilder((s) => s.step);
  const setStep = useBuilder((s) => s.setStep);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const form = () => readForm(store.getState().data);

  const add = () => {
    const current = form();
    edits.apply(...addStepOps(current));
    setStep(stepCount(current));
  };
  const rename = (index: number) => {
    setDraft(titles[index] ?? "");
    setRenaming(index);
  };
  const saveName = () => {
    if (renaming === null) return;
    const title = draft.trim();
    if (title && title !== titles[renaming]) edits.apply(...renameStepOps(form(), renaming, title));
    setRenaming(null);
  };
  const remove = (index: number) => {
    edits.apply(...removeStepOps(form(), index));
    setStep(Math.max(0, Math.min(step, titles.length - 2)));
  };
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = (index + (event.key === "ArrowRight" ? 1 : -1) + titles.length) % titles.length;
      setStep(next);
      requestAnimationFrame(() => document.getElementById(`kit-step-${next}`)?.focus());
    } else if (event.key === "F2") {
      event.preventDefault();
      rename(index);
    }
  };

  if (titles.length <= 1) {
    return (
      <div className="kit-steps kit-steps--single">
        <Button size="sm" variant="quiet" icon="plus" onClick={add}>
          {/* i18n: Form builder: button over the canvas of a one-step form that adds a second step. */ intl.formatMessage({ id: "mjaj0nf4", defaultMessage: "Split into steps" })}
        </Button>
      </div>
    );
  }

  return (
    <div className="kit-steps">
      <div className="kit-steps__list" role="tablist" aria-label={/* i18n: Form builder: screen reader label of the tabs of a form's steps. */ intl.formatMessage({ id: "zv4y1keu", defaultMessage: "Steps of this form" })}>
        {titles.map((title, index) => {
          const items: MenuItem[] = [
            { id: "rename", label: /* i18n: Form builder, a step's menu: renames the step. */ intl.formatMessage({ id: "x05hqfgs", defaultMessage: "Rename step…" }), onSelect: () => rename(index) },
            {
              id: "remove",
              label: /* i18n: Form builder, a step's menu: removes the step. Its fields move to another step. */ intl.formatMessage({ id: "zjz43xmd", defaultMessage: "Remove step" }),
              tone: "danger",
              onSelect: () => remove(index),
              hint: counts[index]
                ? /* i18n: Form builder, a step's menu: beside Remove step, how many of its fields move to another step. */ intl.formatMessage({ id: "ehw99jxc", defaultMessage: "{count, plural, one {# field moves} other {# fields move}}" }, { count: counts[index] ?? 0 })
                : undefined,
            },
          ];
          return (
            <span key={index} className={cx("kit-step", index === step && "kit-step--current")}>
              {renaming === index ? (
                <input
                  className="g-input g-input--sm kit-step__rename"
                  // i18n: Form builder: screen reader label of the box a step's title is typed in when it is renamed. {number} is the step's number.
                  aria-label={intl.formatMessage({ id: "s7ljlo8x", defaultMessage: "Name of step {number, number}" }, { number: index + 1 })}
                  value={draft}
                  autoFocus
                  onChange={(event) => setDraft(event.target.value)}
                  onBlur={saveName}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") saveName();
                    if (event.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <button
                  id={`kit-step-${index}`}
                  type="button"
                  role="tab"
                  aria-selected={index === step}
                  tabIndex={index === step ? 0 : -1}
                  className="kit-step__tab"
                  onClick={() => setStep(index)}
                  onDoubleClick={() => rename(index)}
                  onKeyDown={(event) => onTabKey(event, index)}
                >
                  <span className="kit-step__number">{index + 1}</span>
                  {title}
                  <span className="kit-step__count">{counts[index] ?? 0}</span>
                </button>
              )}
              <Menu
                // i18n: Form builder: screen reader label of a step's menu. {title} is the step's title.
                label={intl.formatMessage({ id: "iy5vda0e", defaultMessage: "{title} options" }, { title })}
                items={items}
                placement="bottom-end"
                trigger={(props) => (
                  <button {...props} type="button" className="g-btn g-btn--quiet g-btn--sm g-btn--icon kit-step__more" aria-label={/* i18n: Form builder: screen reader label of the button that opens a step's menu. {title} is the step's title. */ intl.formatMessage({ id: "j9n1tz4i", defaultMessage: "More for {title}" }, { title })}>
                    <Icon name="chevron-down" />
                  </button>
                )}
              />
            </span>
          );
        })}
      </div>
      <Button size="sm" variant="quiet" icon="plus" onClick={add}>
        {/* i18n: Form builder: button beside the step tabs that adds a step. */ intl.formatMessage({ id: "r5ig8thk", defaultMessage: "Add step" })}
      </Button>
    </div>
  );
}
