import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { PRODUCT } from "@galley/core/brand";
import { useMeta } from "@/lib/stores/meta";
import { Button, Dialog, Field, Input } from "@/ui";
import { addCommand } from "./words";

/**
 * Adding a plugin is a command on purpose: the server has no install route,
 * because installing downloads a package from npm and runs it with the
 * app's access. Shown in a clean dialog (and exported for standalone use).
 */
export function AddPlugin({ initialName = "" }: { initialName?: string }) {
  const intl = useIntl();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const [name, setName] = useState(initialName);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setName(initialName);
    setCopied(false);
  }, [initialName]);

  const command = addCommand(PRODUCT.slug, name.trim() || "<name>");

  return (
    <div className="plg-add__form">
      <Field
        // i18n: Label of the box in the Install a plugin dialog for what to install.
        label={intl.formatMessage({ id: "ne507fn0", defaultMessage: "Package name or folder" })}
        // i18n: Under the box in the Install a plugin dialog. npm is the package registry; a .tgz file is a packed package.
        hint={intl.formatMessage({ id: "gv55b32m", defaultMessage: "From npm, a local folder, or a .tgz file. Leave empty to copy the command template." })}
      >
        <Input
          data-autofocus
          mono
          spellCheck={false}
          value={name}
          // i18n-ignore: a sample package name
          placeholder="galley-plugin-example"
          onChange={(event) => {
            setName(event.target.value);
            setCopied(false);
          }}
        />
      </Field>
      <div className="plg-command">
        <code
          className="plg-command__text"
          // i18n: Screen-reader label of the shell command that installs a plugin, in the Install a plugin dialog.
          aria-label={intl.formatMessage({ id: "dfmowjr4", defaultMessage: "Command" })}
        >
          <span className="plg-command__prompt" aria-hidden="true">
            $
          </span>{" "}
          {command}
        </code>
        <Button
          size="sm"
          variant="secondary"
          icon="copy"
          onClick={() => {
            void navigator.clipboard?.writeText(command).then(() => setCopied(true));
          }}
        >
          {copied
            ? /* i18n: The Copy button in the Install a plugin dialog, after it copied the command. Keep it short. */ intl.formatMessage({ id: "ick5u8u6", defaultMessage: "Copied" })
            : /* i18n: Button in the Install a plugin dialog that copies the command. Keep it short. */ intl.formatMessage({ id: "iifbfqt4", defaultMessage: "Copy" })}
        </Button>
      </div>
      <p className="g-hint plg-add__after">
        {hosted
          ? /* i18n: Under the command in the Install a plugin dialog, in a hosted editor (the app runs on a server). */ intl.formatMessage({ id: "ra7a4a2x", defaultMessage: "Then restart the server: a plugin added with the command shows up here after a restart." })
          : /* i18n: Under the command in the Install a plugin dialog, when the app runs on this computer. */ intl.formatMessage({ id: "dbotw4d4", defaultMessage: "Then restart the app: a plugin added with the command shows up here after a restart. This window stays signed in." })}
      </p>
      <span className="g-sr" role="status">
        {copied ? /* i18n: Read by screen readers after the Install a plugin dialog copied the command. */ intl.formatMessage({ id: "l0zic9vx", defaultMessage: "Command copied" }) : ""}
      </span>
    </div>
  );
}

export interface AddPluginDialogProps {
  open: boolean;
  initialName?: string;
  onClose: () => void;
}

export function AddPluginDialog({ open, initialName = "", onClose }: AddPluginDialogProps) {
  const intl = useIntl();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      // i18n: Title of the dialog that shows the command that installs a plugin. Glossary: Install.
      title={intl.formatMessage({ id: "g3xpkdz1", defaultMessage: "Install a plugin" })}
      description={intl.formatMessage(
        // i18n: Under the title of the Install a plugin dialog. server: in a hosted editor (the app runs on a server); other: the app runs on this computer.
        { id: "nao3z782", defaultMessage: "{place, select, server {Plugins are added with a command on the server so installing executable code is always an intentional step.} other {Plugins are added with a command in your terminal so installing executable code is always an intentional step.}}" },
        { place: hosted ? "server" : "terminal" },
      )}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {/* i18n: Button that closes the Install a plugin dialog. */ intl.formatMessage({ id: "r4c5twiq", defaultMessage: "Close" })}
        </Button>
      }
    >
      <div className="plg-add-dialog">
        <AddPlugin initialName={initialName} />
        <TrustNote />
      </div>
    </Dialog>
  );
}

/** What a plugin is allowed to be, said calmly inside a compact disclosure or modal. */
export function TrustNote({ compact = false }: { compact?: boolean }) {
  const intl = useIntl();
  const hosted = useMeta((s) => s.meta?.mode === "hosted");
  const place = hosted ? "server" : "computer";
  const body = (
    <div className="plg-trust__body">
      <p>
        {intl.formatMessage(
          /* i18n: About plugins, on the Plugins screen and in the Install a plugin dialog. <strong> is in bold.
             server: in a hosted editor (the app runs on a server); other: the app runs on this computer. */
          { id: "ir2xxvk7", defaultMessage: "{place, select, server {<strong>A plugin is code that runs inside this app</strong> with the same access the app has on this server — its files and its keys. Add only plugins you trust, as you would any program.} other {<strong>A plugin is code that runs inside this app</strong> with the same access the app has on this computer — its files and its keys. Add only plugins you trust, as you would any program.}}" },
          { place, strong: (chunks) => <strong>{chunks}</strong> },
        )}
      </p>
      <p>
        {intl.formatMessage(
          /* i18n: About plugins, on the Plugins screen and in the Install a plugin dialog, after "A plugin is code that
             runs inside this app…". server: in a hosted editor (the app runs on a server); other: the app runs on this
             computer, and the last sentence is about running it on a server instead. */
          { id: "k3yabgbq", defaultMessage: "{place, select, server {Plugins a site names in its settings file load only for that site, and can’t change the image or video generator, which is chosen for the whole app. On this shared server they stay off unless whoever runs it allows them.} other {Plugins a site names in its settings file load only for that site, and can’t change the image or video generator, which is chosen for the whole app. On a shared server that people sign in to, they stay off unless whoever runs it allows them.}}" },
          { place },
        )}
      </p>
    </div>
  );

  if (compact) {
    return (
      <details className="plg-trust-disclosure">
        <summary>{/* i18n: Disclosure at the foot of the Plugins screen that opens the note about what a plugin may do. */ intl.formatMessage({ id: "zh996ose", defaultMessage: "About plugin permissions and security" })}</summary>
        {body}
      </details>
    );
  }
  return (
    <aside
      className="plg-trust"
      // i18n: Screen-reader label of the note about what a plugin may do, in the Install a plugin dialog.
      aria-label={intl.formatMessage({ id: "r0ywf43f", defaultMessage: "About plugins" })}
    >
      {body}
    </aside>
  );
}
