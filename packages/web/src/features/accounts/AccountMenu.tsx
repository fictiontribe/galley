/**
 * Who is signed in, at the end of the top bar on a hosted install with
 * accounts: their initials and name, opening a menu with the editor's own
 * pages (as the role allows) and Sign out. In every frame it is the one
 * place for them. Nothing at all where there are no accounts.
 */
import { useNavigate } from "react-router-dom";
import { errorShape } from "@/lib/api";
import { signOut } from "@/lib/auth";
import { useAccount, useMay } from "@/lib/may";
import { notify } from "@/lib/stores/toasts";
import { Menu, type MenuItem } from "@/ui";
import { serverPageName } from "@/features/install/logic";
import { initials, personLabel, roleLabel } from "./logic";
import "./accounts.css";

export function AccountMenu() {
  const account = useAccount();
  const may = useMay();
  const navigate = useNavigate();
  if (!account) return null;
  const who = personLabel(account);
  const editor: MenuItem[] = [
    ...(may("PATCH /api/settings") ? [{ id: "settings", label: "App settings", icon: "settings" as const, onSelect: () => navigate("/settings") }] : []),
    ...(may("GET /api/install") ? [{ id: "install", label: serverPageName(true), icon: "install" as const, onSelect: () => navigate("/install") }] : []),
    ...(may("POST /api/plugins/enabled") ? [{ id: "plugins", label: "Plugins", icon: "plugin" as const, onSelect: () => navigate("/plugins") }] : []),
  ];
  return (
    <Menu
      label="Your account"
      placement="bottom-end"
      items={[
        { kind: "heading", id: "who", label: `${who} · ${roleLabel(account.role, account.customRole)}` },
        { id: "account", label: "Your account", icon: "person", onSelect: () => navigate("/account") },
        ...editor,
        { kind: "separator", id: "sep" },
        {
          id: "sign-out",
          label: "Sign out",
          onSelect: () =>
            void signOut()
              .then(() => navigate("/login", { replace: true }))
              .catch((caught: unknown) => notify({ tone: "danger", title: "Couldn’t sign out", body: errorShape(caught).message })),
        },
      ]}
      trigger={(props) => (
        <button type="button" className="accounts-menu" title={`Signed in as ${who}`} aria-label={`Signed in as ${who}. Your account`} {...props}>
          <span className="accounts-menu__initials" aria-hidden="true">
            {initials(account)}
          </span>
          <span className="accounts-menu__name app-hide-narrow">{who}</span>
        </button>
      )}
    />
  );
}
