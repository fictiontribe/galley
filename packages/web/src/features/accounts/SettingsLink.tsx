/**
 * A link to a settings page from somewhere else ("Open settings" when the
 * assistant has no key, "Open site settings" when the preview stopped). For
 * someone whose role doesn't include that page, a plain line saying who can
 * do it instead — never a link to a page they can't use.
 */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { ApiRouteKey } from "@galley/core/api";
import { message } from "@/lib/intl";
import { useMay } from "@/lib/may";

/* i18n: In place of a link to a settings page, for someone whose role doesn't include that page (“Open settings” when the
   assistant has no key). "This editor" is the hosted app, not the Editor role; an owner is a person with the Owner role. */
export const ASK_AN_OWNER = message({ id: "ovv8olgg", defaultMessage: "An owner of this editor can set this up." });

export function SettingsLink({ route, to, className, children, fallback }: { route: ApiRouteKey; to: string; className?: string; children: ReactNode; fallback?: ReactNode }) {
  const intl = useIntl();
  const may = useMay();
  if (may(route)) {
    return (
      <Link className={className} to={to}>
        {children}
      </Link>
    );
  }
  return fallback === null ? null : <span className="g-hint">{fallback ?? intl.formatMessage(ASK_AN_OWNER)}</span>;
}
