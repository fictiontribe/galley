import { useCallback, useRef, useState } from "react";
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { useIntl } from "react-intl";
import { BodyAddonAdditions } from "@/additions/places";
import { message, type Descriptor } from "@/lib/intl";
import { EditMark, ProofMark, keyName } from "@/ui";
import { CodeEditor, type CodeEditorHandle } from "@/ui/form/CodeEditor";
import { insertLink, toggleLinePrefix, toggleWrap, wordCount } from "@/ui/form/markdownText";
import { ToolButton } from "@/ui/form/ToolButton";
import type { FormIconName } from "@/ui/form/FormIcon";
import { useBodyChanged, useForm, useFormState } from "../form/context";
import { BODY_KEY } from "../form/store";

interface Tool {
  icon: FormIconName;
  label: Descriptor;
  keys?: string;
  run: (handle: CodeEditorHandle) => void;
}

const MOD = keyName("mod");

const TOOLS: Tool[] = [
  { icon: "heading", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): make the line a heading. Short. */ message({ id: "z99zltj4", defaultMessage: "Heading" }), keys: `${MOD}⌥2`, run: (h) => h.edit((t, s, e) => toggleLinePrefix(t, s, e, "## ")) },
  { icon: "bold", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): bold text. Short. */ message({ id: "srb6mkhk", defaultMessage: "Bold" }), keys: `${MOD}B`, run: (h) => h.edit((t, s, e) => toggleWrap(t, s, e, "**")) },
  { icon: "italic", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): italic text. Short. */ message({ id: "x8y1hxvg", defaultMessage: "Italic" }), keys: `${MOD}I`, run: (h) => h.edit((t, s, e) => toggleWrap(t, s, e, "*")) },
  { icon: "link", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): add a link. Short. */ message({ id: "k5tok7ik", defaultMessage: "Link" }), keys: `${MOD}K`, run: (h) => h.edit((t, s, e) => insertLink(t, s, e)) },
  { icon: "list-bullet", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): a list with bullets. Short. */ message({ id: "xansi4tw", defaultMessage: "Bulleted list" }), keys: `${MOD}⇧8`, run: (h) => h.edit((t, s, e) => toggleLinePrefix(t, s, e, "- ")) },
  { icon: "list-number", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): a numbered list. Short. */ message({ id: "lom49akm", defaultMessage: "Numbered list" }), run: (h) => h.edit((t, s, e) => toggleLinePrefix(t, s, e, "1. ")) },
  { icon: "quote", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): a block quote. Short. */ message({ id: "z95poua4", defaultMessage: "Quote" }), keys: `${MOD}⇧9`, run: (h) => h.edit((t, s, e) => toggleLinePrefix(t, s, e, "> ")) },
  { icon: "code", label: /* i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): code text. Short. */ message({ id: "zazppu7q", defaultMessage: "Code" }), keys: `${MOD}E`, run: (h) => h.edit((t, s, e) => toggleWrap(t, s, e, "`")) },
];

function BodyState() {
  const intl = useIntl();
  const state = useFormState((s) => s.saveState[BODY_KEY]);
  const refusal = useFormState((s) => s.refusals[BODY_KEY]);
  if (refusal) {
    return (
      <span className="g-error-text">
        <ProofMark kind="bang" />
        {refusal}
      </span>
    );
  }
  if (!state) return null;
  return <span className={`app-save-note app-save-note--${state}`}>{state === "saving" ? /* i18n: Beside the Main text heading while its change is being saved. Short. */ intl.formatMessage({ id: "waksdw74", defaultMessage: "Saving…" }) : /* i18n: Beside the Main text heading once its change is saved. Short. */ intl.formatMessage({ id: "bm1zji41", defaultMessage: "Saved" })}</span>;
}

/** The main text: CodeMirror in the writing face, a formatting toolbar, images from media, a word count. */
export function BodyEditor() {
  const intl = useIntl();
  // i18n: Name of an entry's main text (its body): the heading above its editor, the editor's screen reader name, and what the assistant is told the person is in.
  const mainText = intl.formatMessage({ id: "qxmv7p4n", defaultMessage: "Main text" });
  const { store, siteId, entryPath, pickImage, select } = useForm();
  const body = useFormState((s) => s.body ?? "");
  const edited = useBodyChanged();
  const handle = useRef<CodeEditorHandle | null>(null);
  const [cmView, setCmView] = useState<EditorView | null>(null);
  const [extraExtensions, setExtraExtensions] = useState<Extension[]>([]);
  const [readOnly, setReadOnly] = useState(false);
  const [managedValue, setManagedValue] = useState(false);
  const onExtensions = useCallback((next: Extension[]) => setExtraExtensions(next), []);
  const onReadOnly = useCallback((next: boolean) => setReadOnly(next), []);
  const onManagedValue = useCallback((next: boolean) => setManagedValue(next), []);

  const insertImage = async () => {
    const url = await pickImage();
    if (!url) return;
    handle.current?.edit((text, start, end) => {
      const alt = text.slice(start, end);
      const snippet = `![${alt}](${url})`;
      const caret = start + 2;
      return { text: text.slice(0, start) + snippet + text.slice(end), start: caret, end: caret + alt.length };
    });
  };

  return (
    <section className="app-body" aria-labelledby="body-label" data-path={BODY_KEY}>
      <div className="g-field__head app-body__head">
        <span className="g-label" id="body-label">
          {mainText}
        </span>
        {edited ? (
          <EditMark />
        ) : null}
        <span className="app-field-aside">
          <BodyState />
        </span>
      </div>
      <BodyAddonAdditions
        siteId={siteId}
        entryPath={entryPath}
        store={store}
        view={cmView}
        setExtensions={onExtensions}
        setReadOnly={onReadOnly}
        setManagedValue={onManagedValue}
      />
      <div className="app-body__frame">
        <div className="app-body__toolbar" role="toolbar" aria-label={/* i18n: Screen reader name of the main text's formatting toolbar. */ intl.formatMessage({ id: "lyqqmnth", defaultMessage: "Formatting" })}>
          {TOOLS.map((tool) => (
            <ToolButton key={tool.icon} icon={tool.icon} label={intl.formatMessage(tool.label)} shortcut={tool.keys} disabled={readOnly} onClick={() => handle.current && tool.run(handle.current)} />
          ))}
          <ToolButton
            icon="image"
            // i18n: Button in the main text's formatting toolbar (tooltip and screen reader name): pick an image from Media to put in the text. Short.
            label={intl.formatMessage({ id: "lpumm3dh", defaultMessage: "Image from media" })}
            disabled={readOnly}
            onClick={() => void insertImage()}
            className="app-body__image"
          />
        </div>
        <CodeEditor
          handle={handle}
          value={body}
          language="markdown"
          variant="prose"
          shortcuts
          label={mainText}
          // i18n: Placeholder of an entry's empty main text editor.
          placeholder={intl.formatMessage({ id: "jr1cohn6", defaultMessage: "Write the main text here…" })}
          extensions={extraExtensions}
          readOnly={readOnly}
          managedValue={managedValue}
          onView={setCmView}
          onChange={(text) => {
            if (!managedValue) store.actions.editBody(text);
          }}
          onBlur={() => {
            if (!managedValue) store.actions.commitBody();
          }}
          onFocus={() => select(mainText)}
        />
        <div className="app-body__foot">
          <span>{/* i18n: Under the main text editor: how many words it has. */ intl.formatMessage({ id: "sqq1o083", defaultMessage: "{count, plural, one {# word} other {# words}}" }, { count: wordCount(body) })}</span>
          <span className="g-faint">
            {intl.formatMessage(
              /* i18n: Shortcut hint under the main text editor. {bold}, {italic} and {link} are key combinations, such as ⌘B, ⌘I and ⌘K
                 (Ctrl+B… on Windows), each followed by what it does. */
              { id: "j451e2jr", defaultMessage: "{bold} bold · {italic} italic · {link} link" },
              { bold: `${MOD}B`, italic: `${MOD}I`, link: `${MOD}K` },
            )}
          </span>
        </div>
      </div>
    </section>
  );
}
