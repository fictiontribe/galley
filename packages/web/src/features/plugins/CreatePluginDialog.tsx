import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import { useChatUi } from "@/features/chat/store";
import { notify } from "@/lib/stores/toasts";
import { Button, Dialog, Field, Textarea } from "@/ui";
import { AI_STARTER_IDEAS, PLUGIN_DOCS_URL, buildPluginPrompt } from "./directory";

export interface CreatePluginDialogProps {
  open: boolean;
  /** Optional pre-filled idea (e.g. from a Directory blueprint card). */
  initialIdea?: string;
  /** The site to open in Galley's assistant (current site or most recent site). */
  targetSiteId: string | null;
  onClose: () => void;
}

/**
 * Web 4.0 AI plugin creator: describe what you need in plain words, then hand
 * it directly to Galley's build-mode assistant or copy a ready-to-paste prompt
 * for Claude Code, Cursor, or any MCP agent.
 */
export function CreatePluginDialog({ open, initialIdea = "", targetSiteId, onClose }: CreatePluginDialogProps) {
  const intl = useIntl();
  const navigate = useNavigate();
  const [idea, setIdea] = useState(initialIdea);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setIdea(initialIdea);
      setCopied(false);
    }
  }, [open, initialIdea]);

  const trimmed = idea.trim();
  const prompt = trimmed ? buildPluginPrompt(trimmed) : "";

  const openInAssistant = () => {
    if (!targetSiteId || !prompt) return;
    useChatUi.getState().offerDraft(targetSiteId, prompt, "build");
    onClose();
    navigate(`/sites/${targetSiteId}/edit`);
  };

  const copyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard?.writeText(prompt);
      setCopied(true);
      notify({
        tone: "success",
        // i18n: Toast title after Copy agent prompt in the Create a plugin with AI dialog.
        title: intl.formatMessage({ id: "nei9gc2l", defaultMessage: "Plugin prompt copied" }),
        // i18n: Toast body after Copy agent prompt. Claude Code and Cursor are product names.
        body: intl.formatMessage({ id: "lehzd9zj", defaultMessage: "Paste it into Claude Code, Cursor, or any coding agent." }),
      });
    } catch {
      notify({
        tone: "danger",
        // i18n: Toast title when the Create a plugin with AI dialog couldn't copy the prompt.
        title: intl.formatMessage({ id: "kb9v8l8j", defaultMessage: "Couldn’t copy to clipboard" }),
      });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      // i18n: Title of the dialog that turns a description into a plugin, written by AI.
      title={intl.formatMessage({ id: "apz9dohu", defaultMessage: "Create a plugin with AI" })}
      // i18n: Under the title of the Create a plugin with AI dialog. JavaScript is a programming language's name.
      description={intl.formatMessage({ id: "rfj1872p", defaultMessage: "Every Galley plugin is a single JavaScript file with zero build step. Describe what you want and let AI write and wire it into your site." })}
      footer={
        <>
          <a className="plg-ai__docs" href={PLUGIN_DOCS_URL} target="_blank" rel="noreferrer">
            {/* i18n: Link in the Create a plugin with AI dialog to the documentation for plugin authors. */ intl.formatMessage({ id: "cxqjsdx8", defaultMessage: "Plugin API docs" })}
          </a>
          <Button variant="quiet" onClick={onClose}>
            {/* i18n: Button that closes the Create a plugin with AI dialog. */ intl.formatMessage({ id: "j9yq5nye", defaultMessage: "Cancel" })}
          </Button>
          <Button variant="secondary" icon="copy" disabled={!trimmed} onClick={() => void copyPrompt()}>
            {copied
              ? /* i18n: The Copy agent prompt button, after it copied the prompt. Keep it short. */ intl.formatMessage({ id: "sp24f2ur", defaultMessage: "Copied prompt" })
              : /* i18n: Button in the Create a plugin with AI dialog: copies a prompt to paste into an AI coding agent. Keep it short. */ intl.formatMessage({ id: "a70rb79m", defaultMessage: "Copy agent prompt" })}
          </Button>
          {targetSiteId ? (
            <Button variant="primary" icon="chat" disabled={!trimmed} onClick={openInAssistant}>
              {/* i18n: Button in the Create a plugin with AI dialog: opens the site's editor with the prompt in the assistant's message box. Glossary: The assistant. Keep it short. */ intl.formatMessage({ id: "l6zuyipw", defaultMessage: "Build with Assistant" })}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="plg-ai">
        <Field
          // i18n: Label of the box in the Create a plugin with AI dialog where the person describes the plugin.
          label={intl.formatMessage({ id: "ufx8gyrk", defaultMessage: "What should this plugin do?" })}
          // i18n: Under the box in the Create a plugin with AI dialog.
          hint={intl.formatMessage({ id: "ljgf8cht", defaultMessage: "Include any third-party service, trigger (before/after publish, form submission, assistant tool), or settings it needs." })}
        >
          <Textarea
            data-autofocus
            rows={4}
            value={idea}
            // i18n: Sample in the empty box of the Create a plugin with AI dialog. Slack and Notion are product names.
            placeholder={intl.formatMessage({ id: "kugr0qud", defaultMessage: "e.g. Post a summary to Slack whenever a page is published, or add a Notion destination for contact forms…" })}
            onChange={(event) => {
              setIdea(event.target.value);
              setCopied(false);
            }}
          />
        </Field>

        <div
          className="plg-ai__chips"
          role="group"
          // i18n: Screen-reader label of the chips in the Create a plugin with AI dialog that fill in an idea.
          aria-label={intl.formatMessage({ id: "t9lu5cpj", defaultMessage: "Starter ideas" })}
        >
          <span className="g-eyebrow">{/* i18n: Small heading over the chips in the Create a plugin with AI dialog that fill in an idea. */ intl.formatMessage({ id: "mzh0hi5c", defaultMessage: "Quick starters" })}</span>
          <div className="plg-ai__chip-row">
            {AI_STARTER_IDEAS.map((preset) => {
              const label = intl.formatMessage(preset.label);
              return (
                <button
                  key={label}
                  type="button"
                  className="plg-chip"
                  onClick={() => {
                    setIdea(intl.formatMessage(preset.idea));
                    setCopied(false);
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="plg-ai__note g-hint">
          {intl.formatMessage(
            /* i18n: At the foot of the Create a plugin with AI dialog: what the AI makes. Each <code> holds code: {file}
               is a file name, {contract} the plugin format's version, {config} the site's settings file. */
            { id: "z8wl1u1s", defaultMessage: "Creates a self-contained <code>{file}</code> using <code>{contract}</code>, stores keys as secret settings, and registers it in <code>{config}</code>." },
            // i18n-ignore: file names and code
            { file: "./tools/plugin.mjs", contract: "apiVersion: 1", config: "galley.config.json", code: (chunks) => <code className="g-mono">{chunks}</code> },
          )}
        </p>
      </div>
    </Dialog>
  );
}
