/**
 * Who is signed in, at the end of the top bar on a hosted install with
 * accounts: their initials and name, opening a menu with the editor's own
 * pages (as the role allows) and Sign out. In every frame it is the one
 * place for them. Nothing at all where there are no accounts.
 */
import { useIntl } from "react-intl";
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
  const intl = useIntl();
  const account = useAccount();
  const may = useMay();
  const navigate = useNavigate();
  if (!account) return null;
  const who = personLabel(account);
  // i18n: The account menu at the end of the top bar: its screen-reader name, and its item that opens the Your account screen (a screen name).
  const yourAccount = intl.formatMessage({ id: "h9fvcgri", defaultMessage: "Your account" });
  const editor: MenuItem[] = [
    ...(may("PATCH /api/settings") ? [{ id: "settings", label: /* i18n: Account menu item that opens App settings (a screen name). Keep it short. */ intl.formatMessage({ id: "wrod8m5x", defaultMessage: "App settings" }), icon: "settings" as const, onSelect: () => navigate("/settings") }] : []),
    ...(may("GET /api/install") ? [{ id: "install", label: serverPageName(true), icon: "install" as const, onSelect: () => navigate("/install") }] : []),
    ...(may("POST /api/plugins/enabled") ? [{ id: "plugins", label: /* i18n: Account menu item that opens Plugins (a screen name). Keep it short. */ intl.formatMessage({ id: "ggmey2ks", defaultMessage: "Plugins" }), icon: "plugin" as const, onSelect: () => navigate("/plugins") }] : []),
  ];
  return (
    <Menu
      label={yourAccount}
      placement="bottom-end"
      items={[
        {
          kind: "heading",
          id: "who",
          label: intl.formatMessage(
            // i18n: Heading at the top of the account menu: who is signed in, then their role. {who} is their name or e-mail; {role} is their role's name (“Editor”, or a custom role as “Marketing (Editor)”).
            { id: "t9an414h", defaultMessage: "{who} · {role}" },
            { who, role: roleLabel(account.role, account.customRole) },
          ),
        },
        { id: "account", label: yourAccount, icon: "person", onSelect: () => navigate("/account") },
        ...editor,
        { kind: "separator", id: "sep" },
        {
          id: "sign-out",
          label: /* i18n: Account menu item that signs you out of this browser. Keep it short. */ intl.formatMessage({ id: "bn6a5kkh", defaultMessage: "Sign out" }),
          onSelect: () =>
            void signOut()
              .then(() => navigate("/login", { replace: true }))
              .catch((caught: unknown) => notify({ tone: "danger", title: /* i18n: Toast title when signing out failed. The server's reason follows. */ intl.formatMessage({ id: "dbco76uo", defaultMessage: "Couldn’t sign out" }), body: errorShape(caught).message })),
        },
      ]}
      trigger={(props) => (
        <button
          type="button"
          className="accounts-menu"
          title={intl.formatMessage(
            // i18n: Tooltip of the account button at the end of the top bar. {who} is the signed-in person's name or e-mail.
            { id: "z885d42w", defaultMessage: "Signed in as {who}" },
            { who },
          )}
          aria-label={intl.formatMessage(
            // i18n: Screen-reader name of the account button at the end of the top bar, which opens the account menu. {who} is the signed-in person's name or e-mail.
            { id: "was2gatn", defaultMessage: "Signed in as {who}. Your account" },
            { who },
          )}
          {...props}
        >
          <span className="accounts-menu__initials" aria-hidden="true">
            {initials(account)}
          </span>
          <span className="accounts-menu__name app-hide-narrow">{who}</span>
        </button>
      )}
    />
  );
}
