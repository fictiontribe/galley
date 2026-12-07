/**
 * What the palette, canvas and inspector do to the field list. Moves and
 * removals go through the same list plans as the content form's section
 * cards (so they produce the same edits), and offer Undo.
 */
import { useMemo, useRef } from "react";
import type { FormField } from "@galley/core/kit";
import { useForm } from "@/features/content/form/context";
import { planMove, planRemove } from "@/features/content/fields/items/listPlan";
import { insertOp } from "@/features/content/form/ops";
import { currentIntl } from "@/lib/intl";
import { notify, useToasts } from "@/lib/stores/toasts";
import { defaultField, type PaletteKind } from "../logic/fieldTypes";
import { describeUses, FIELDS, fieldUsesOps, insertFieldsOps, moveToStepOps, removeInsertedOps, stepOf, widthOps } from "../logic/fieldOps";
import { readForm, toJson } from "../logic/json";
import { uniqueName } from "../logic/names";
import { useBuilderStore } from "./builderState";

export interface FieldActions {
  /** Add a field of this kind at `index` (on the step showing); selects it. */
  add: (kind: PaletteKind, index?: number) => void;
  /** Add ready-made fields at the end, as one edit; `title` is the toast's title once they're in (“Tracking fields added”). */
  addMany: (fields: FormField[], title: string) => void;
  move: (from: number, to: number, options?: { announce?: boolean }) => void;
  duplicate: (index: number) => void;
  remove: (index: number) => void;
  width: (index: number, width: "full" | "half") => void;
  toStep: (index: number, step: number) => void;
}

/** What a toast calls the field: its label, the start of its text, or its name; null when it has none of them. */
const nameOf = (field: FormField | undefined) => field?.label?.trim() || field?.text?.trim().slice(0, 40) || field?.id || null;

const MOVE_TOAST_MS = 8000;

export function useFieldActions(): FieldActions {
  const { store } = useForm();
  const builder = useBuilderStore();
  const lastMove = useRef<{ fieldId: string; origin: number; at: number; toastId: number; time: number } | null>(null);

  return useMemo<FieldActions>(() => {
    const form = () => readForm(store.getState().data);
    const apply = store.actions.apply;
    const ids = () => form().fields.map((field) => field.id);
    return {
      add(kind, index) {
        const current = form();
        const step = builder.getState().step;
        const at = index ?? current.fields.length;
        const field = defaultField(kind, ids(), step);
        apply(...insertFieldsOps(at, [field]));
        builder.getState().markFresh(field.id);
        builder.getState().select(field.id);
      },
      addMany(fields, title) {
        if (fields.length === 0) return;
        const at = form().fields.length;
        const step = builder.getState().step;
        const placed = fields.map((field) => (step > 0 ? { ...field, step } : field));
        apply(...insertFieldsOps(at, placed));
        const intl = currentIntl();
        notify({
          tone: "neutral",
          title,
          // i18n: Toast after adding ready-made hidden fields (tracking fields) to a form. {count} is how many.
          body: intl.formatMessage(
            {
              id: "f066lxdq",
              defaultMessage:
                "{count, plural, one {# hidden field at the end of the form. Visitors don’t see them; they’re sent with the answers.} other {# hidden fields at the end of the form. Visitors don’t see them; they’re sent with the answers.}}",
            },
            { count: fields.length },
          ),
          action: { label: /* i18n: Toast button that takes back the fields just added. Short. */ intl.formatMessage({ id: "vkc0o4e8", defaultMessage: "Undo" }), onClick: () => apply(...removeInsertedOps(at, placed.length)) },
          duration: 10000,
        });
      },
      move(from, to, options) {
        const current = form();
        const plan = planMove(FIELDS, current.fields.length, from, to);
        if (!plan) return;
        apply(...plan.ops);
        if (!options?.announce) return;
        const field = current.fields[from];
        // Moving one field again and again (Alt+↓ three times) is one move to the person: one toast, whose Undo puts it back where it started.
        const last = lastMove.current;
        const continuing = last !== null && last.fieldId === field?.id && last.at === from && Date.now() - last.time < MOVE_TOAST_MS;
        const origin = continuing ? last.origin : from;
        if (continuing) useToasts.getState().dismiss(last.toastId);
        const intl = currentIntl();
        const name = nameOf(field);
        const toastId = notify({
          tone: "neutral",
          title: name
            ? /* i18n: Toast (read out by screen readers) after a form field was moved with the keyboard. {name} is the field's label, or its name when it has no label. */ intl.formatMessage(
                { id: "a1esf4op", defaultMessage: "{name} moved" },
                { name },
              )
            : /* i18n: Toast (read out by screen readers) after a form field with no label was moved with the keyboard. */ intl.formatMessage({ id: "lqp2705n", defaultMessage: "Field moved" }),
          action: {
            // i18n: Toast button that puts the moved field back where it was. Short.
            label: intl.formatMessage({ id: "nzwufnjs", defaultMessage: "Undo" }),
            onClick: () => {
              lastMove.current = null;
              const back = planMove(FIELDS, form().fields.length, to, origin);
              if (back) apply(...back.ops);
            },
          },
          duration: MOVE_TOAST_MS,
        });
        lastMove.current = field ? { fieldId: field.id, origin, at: to, toastId, time: Date.now() } : null;
      },
      duplicate(index) {
        const current = form();
        const field = current.fields[index];
        if (!field) return;
        const copy: FormField = { ...structuredClone(field), id: uniqueName(field.id || "field", ids()) };
        // i18n-ignore: site content, written into the form's file.
        if (copy.label) copy.label = `${copy.label} (copy)`;
        apply(insertOp(FIELDS, index + 1, toJson(copy)));
        builder.getState().select(copy.id, true);
      },
      remove(index) {
        const current = form();
        const raw = store.getState().data.fields;
        const plan = planRemove(FIELDS, Array.isArray(raw) ? raw : [], index);
        if (!plan) return;
        const field = current.fields[index];
        // Rules, mappings and passed answers naming the field go with it, in the same edit and the same Undo.
        const uses = fieldUsesOps(current, index);
        const went = describeUses(uses);
        apply(...uses.ops, ...plan.ops);
        if (builder.getState().selected === field?.id) builder.getState().select(null);
        const intl = currentIntl();
        const name = nameOf(field);
        notify({
          tone: "neutral",
          title: name
            ? /* i18n: Toast title after a form field was removed. {name} is the field's label, or its name when it has no label. */ intl.formatMessage({ id: "dafnfmjd", defaultMessage: "{name} removed" }, { name })
            : /* i18n: Toast title after a form field with no label was removed. */ intl.formatMessage({ id: "v3t9py79", defaultMessage: "Field removed" }),
          body: went
            ? /* i18n: Toast after a form field was removed with the rules, mappings or answers passed to a page that named it. {uses} lists them, such as “2 rules and 1 mapping”, joined the way your language joins a list; rephrase around it (“… went too: {uses}”) if the list needs a case of its own. Undo is the toast's button. */ intl.formatMessage(
                { id: "eg9ka9ox", defaultMessage: "The {uses} that named it went too, so nothing points at a missing field. Undo puts all of it back." },
                { uses: went },
              )
            : /* i18n: Toast after a form field was removed. Undo is the toast's button. */ intl.formatMessage({ id: "jpulffpb", defaultMessage: "The field is gone from this form. Undo puts it back where it was." }),
          action: { label: /* i18n: Toast button that puts the removed field back, with what went with it. Short. */ intl.formatMessage({ id: "ejire7e6", defaultMessage: "Undo" }), onClick: () => apply(...plan.undo, ...uses.undo) },
          duration: 10000,
        });
      },
      width(index, width) {
        apply(...widthOps(form(), index, width));
      },
      toStep(index, step) {
        const current = form();
        const field = current.fields[index];
        if (!field || stepOf(field) === step) return;
        apply(...moveToStepOps(current, index, step));
        builder.getState().setStep(step);
      },
    };
  }, [store, builder]);
}
