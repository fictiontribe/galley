import type { FieldPath, JsonValue } from "@galley/core/types";
import { useIntl } from "react-intl";
import { notify } from "@/lib/stores/toasts";
import { Button } from "@/ui";
import { readChange, useChangeKind, useForm } from "../form/context";
import { putBackOp } from "../form/marks";
import { getAt, hasAt } from "../form/paths";

/** "Put back": restore one field to its live-site value, with Undo in a toast. */
export function PutBack({ path, label }: { path: FieldPath; label: string }) {
  const intl = useIntl();
  const { store, entryPath } = useForm();
  const kind = useChangeKind(path);
  const change = kind ? readChange(entryPath, path) : undefined;
  const op = change ? putBackOp(change) : null;
  if (!op) return null;

  const run = () => {
    const fresh = readChange(entryPath, path);
    const next = fresh ? putBackOp(fresh) : null;
    if (!next) return;
    const data = store.getState().data;
    const had = hasAt(data, path);
    const current: JsonValue | undefined = getAt(data, path);
    store.actions.apply(next);
    notify({
      tone: "neutral",
      // i18n: Toast title after Put back restored a field to the live site's value. {label} is the field's name from the site's config.
      title: intl.formatMessage({ id: "mc36frpm", defaultMessage: "{label} put back" }, { label }),
      // i18n: Toast body after Put back restored a field.
      body: intl.formatMessage({ id: "puylhvsh", defaultMessage: "It matches the live site again." }),
      action: {
        // i18n: Toast button that undoes Put back. Short.
        label: intl.formatMessage({ id: "imbih8ut", defaultMessage: "Undo" }),
        onClick: () => store.actions.apply(had && current !== undefined ? { op: "set", path, value: current } : { op: "unset", path }),
      },
      duration: 8000,
    });
  };

  return (
    <Button
      size="sm"
      variant="quiet"
      className="app-putback"
      onClick={run}
      // i18n: Tooltip of the Put back button beside an edited field.
      title={intl.formatMessage({ id: "in7anxij", defaultMessage: "Restore the live site’s version of this field" })}
    >
      {/* i18n: Button beside an edited field: restore the value the live site has. Short. */ intl.formatMessage({ id: "xl3zc5fh", defaultMessage: "Put back" })}
    </Button>
  );
}
