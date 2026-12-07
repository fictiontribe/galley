import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { message, type Descriptor } from "@/lib/intl";
import { useUi, type PreviewWidth } from "@/lib/stores/ui";
import { IconButton, SegmentedControl, buttonClass, keyName } from "@/ui";
import { Icon, type IconName } from "@/ui/Icon";

export type FrameWidth = PreviewWidth;

/** What a click on the page does: retype text and swap images, arrange its sections, or nothing (just look). */
export type PageTool = "edit" | "arrange" | "browse";

/** The width each page is drawn at; a narrower pane shrinks it to fit (fit.ts). Desktop grows with a wider pane. */
export const WIDTHS: Record<FrameWidth, number> = { desktop: 1280, tablet: 768, phone: 390 };

const WIDTH_OPTIONS: Array<{ value: FrameWidth; label: Descriptor; title: Descriptor }> = [
  {
    value: "desktop",
    // i18n: Preview width choice: the page as on a desktop screen. Short.
    label: message({ id: "w51bbg88", defaultMessage: "Desktop" }),
    // i18n: Tooltip of the Desktop preview width.
    title: message({ id: "xsj3csgb", defaultMessage: "1280 pixels wide or more" }),
  },
  {
    value: "tablet",
    // i18n: Preview width choice: the page as on a tablet. Short.
    label: message({ id: "o0sclzxc", defaultMessage: "Tablet" }),
    // i18n: Tooltip of the Tablet preview width.
    title: message({ id: "znhmmbrp", defaultMessage: "768 pixels wide" }),
  },
  {
    value: "phone",
    // i18n: Preview width choice: the page as on a phone. Short.
    label: message({ id: "yv9deyfs", defaultMessage: "Phone" }),
    // i18n: Tooltip of the Phone preview width.
    title: message({ id: "ndcrvcpn", defaultMessage: "390 pixels wide" }),
  },
];

/** Desktop, tablet or phone: one choice for every preview in the app, remembered on this computer. */
export function WidthControl() {
  const intl = useIntl();
  const width = useUi((s) => s.previewWidth);
  const setWidth = useUi((s) => s.setPreviewWidth);
  return (
    <SegmentedControl
      // i18n: Screen reader name of the preview's Desktop / Tablet / Phone switch.
      label={intl.formatMessage({ id: "c43p9b3q", defaultMessage: "Page width" })}
      options={WIDTH_OPTIONS.map(({ value, label, title }) => ({ value, label: intl.formatMessage(label), title: intl.formatMessage(title) }))}
      value={width}
      onChange={setWidth}
      className="preview-widths"
    />
  );
}

/**
 * A tool's label. In a narrow pane (preview.css) the words give way to the
 * icon; they stay in the button as its accessible name, and the button's
 * title is the tooltip — so no tool is ever cut off.
 */
function toolLabel(icon: IconName, text: string) {
  return (
    <>
      <Icon name={icon} className="preview-tools__icon" />
      <span className="preview-tools__text">{text}</span>
    </>
  );
}

export interface PreviewToolbarProps {
  path: string;
  /** Returns an error sentence when the address isn't a page of this site. */
  onGo: (address: string) => string | null;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  /** Show the width choice here (Proof); the editor shows it in its pane's head. */
  widths: boolean;
  /** Absent when the page can't be changed from here (live site, Proof). `arrange` false: the page has no sections to arrange. */
  tool?: { value: PageTool; onChange: (tool: PageTool) => void; arrange: boolean };
  /** The page on the preview's own address, to open in a new tab. */
  openUrl: string | null;
  /** Opens the new tab itself instead of following `openUrl` (a hosted install's preview needs a fresh entry address). */
  onOpen?: () => void;
}

/** Back, forward, reload, the page's address, widths, click to edit, open in a new tab. */
export function PreviewToolbar({ path, onGo, canBack, canForward, onBack, onForward, onReload, widths, tool, openUrl, onOpen }: PreviewToolbarProps) {
  const intl = useIntl();
  const [draft, setDraft] = useState(path);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) setDraft(path);
  }, [path, editing]);

  // i18n: Tooltip and screen reader name of the preview toolbar's button that opens the previewed page in a new browser tab.
  const openLabel = intl.formatMessage({ id: "rw6yah1m", defaultMessage: "Open this page in a new tab" });

  return (
    <div className="preview-toolbar" role="toolbar" aria-label={/* i18n: Screen reader name of the toolbar over the preview. Preview is the site's pages with the person's changes. */ intl.formatMessage({ id: "cs3in1ok", defaultMessage: "Preview" })}>
      <IconButton icon="chevron-left" label={/* i18n: Tooltip of the preview toolbar's button that goes to the previous page. Short. */ intl.formatMessage({ id: "qclpn30z", defaultMessage: "Back" })} disabled={!canBack} onClick={onBack} />
      <IconButton icon="chevron-right" label={/* i18n: Tooltip of the preview toolbar's button that goes to the next page. Short. */ intl.formatMessage({ id: "kvz0u1nv", defaultMessage: "Forward" })} disabled={!canForward} onClick={onForward} />
      <IconButton icon="refresh" label={/* i18n: Tooltip of the preview toolbar's button that reloads the previewed page. */ intl.formatMessage({ id: "nds8cj8c", defaultMessage: "Reload the page" })} onClick={onReload} />
      <form
        className="preview-address"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = onGo(draft);
          setError(problem);
          if (!problem) {
            setEditing(false);
            (document.activeElement as HTMLElement | null)?.blur();
          }
        }}
      >
        <label className="g-sr" htmlFor="preview-address">
          {/* i18n: Screen reader label of the preview's address field, where a page's path is typed. */ intl.formatMessage({ id: "rtcxsiou", defaultMessage: "Page address" })}
        </label>
        <input
          id="preview-address"
          className="g-input g-input--sm g-input--mono preview-address__input"
          value={draft}
          title={draft}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "preview-address-error" : undefined}
          onFocus={(event) => {
            setEditing(true);
            event.currentTarget.select();
          }}
          onBlur={() => {
            setEditing(false);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDraft(path);
              setError(null);
              event.currentTarget.blur();
            }
          }}
          onChange={(event) => setDraft(event.target.value)}
        />
        {error ? (
          <span id="preview-address-error" className="preview-address__error" role="alert">
            {error}
          </span>
        ) : null}
      </form>
      {widths ? <WidthControl /> : null}
      {tool ? (
        <SegmentedControl
          // i18n: Screen reader name of the preview's switch between Click to edit, Arrange and Browse: what a click on the page does.
          label={intl.formatMessage({ id: "owzszk0i", defaultMessage: "On the page" })}
          className="preview-tools"
          value={tool.value}
          onChange={tool.onChange}
          options={[
            {
              value: "edit",
              label: toolLabel("heading", /* i18n: Preview tool: a click on text or an image on the page edits it. A feature name. Short. */ intl.formatMessage({ id: "sbaujp3i", defaultMessage: "Click to edit" })),
              title: intl.formatMessage(
                /* i18n: Tooltip of the Click to edit tool. Starts with the tool's name and a colon. Enter is the key; {follow} is the shortcut that follows a link, ⌘Enter on a Mac or Ctrl+Enter elsewhere. */
                { id: "c1nmftzb", defaultMessage: "Click to edit: click text or an image on the page to change it. On a link, Enter edits it and {follow} follows it." },
                { follow: keyName("mod") === "⌘" ? "⌘Enter" : "Ctrl+Enter" },
              ),
            },
            ...(tool.arrange
              ? [
                  {
                    value: "arrange" as const,
                    label: toolLabel("rows", /* i18n: Preview tool: move, add and remove the page's sections on the page. A feature name. Short. */ intl.formatMessage({ id: "cck3q68y", defaultMessage: "Arrange" })),
                    // i18n: Tooltip of the Arrange tool. Starts with the tool's name and a colon.
                    title: intl.formatMessage({ id: "ekhwsxkv", defaultMessage: "Arrange: move, add and remove the page’s sections, and switch their options, right on the page." }),
                  },
                ]
              : []),
            {
              value: "browse",
              label: toolLabel("eye", /* i18n: Preview tool: clicks on the page work as they do for a visitor (no editing). Short. */ intl.formatMessage({ id: "r0toh4v7", defaultMessage: "Browse" })),
              // i18n: Tooltip of the Browse tool. Starts with the tool's name and a colon.
              title: intl.formatMessage({ id: "sh8mempo", defaultMessage: "Browse: click links and buttons as a visitor would." }),
            },
          ]}
        />
      ) : null}
      {openUrl ? (
        <a
          className={buttonClass("quiet", "sm", "g-btn--icon")}
          href={openUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={openLabel}
          title={openLabel}
          onClick={
            onOpen
              ? (event) => {
                  event.preventDefault();
                  onOpen();
                }
              : undefined
          }
        >
          <Icon name="external" />
        </a>
      ) : null}
    </div>
  );
}
