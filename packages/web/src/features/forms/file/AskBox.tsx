import { useId, useRef, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import { useMay } from "@/lib/may";
import { Button, ProofMark } from "@/ui";
import { cx } from "@/ui/cx";
import { useAllowBuild, useAssistantPanel, useAssistantReady } from "./assistant";

export interface AskBoxProps {
  /** The box's label, naming what the request is about ("Ask about this form"). */
  label: string;
  /** Prefixed to the request so the assistant knows which file it's about; the person sees it in the chat too. */
  context: string;
  examples: readonly string[];
  placeholder: string;
  /** "line": a screen's own ask line, one field with the button inside it (Scripts). Default: compact, for a tab bar. */
  layout?: "line";
  /** What is asked here usually needs build mode (turning a script on): where this person may use it, the request goes in as a build-mode draft. */
  needsBuild?: boolean;
}

/** Where the assistant has no key: one sentence, then the way to connect it (App settings › Assistant), or who can. */
export function ConnectAssistant({ lead, className }: { lead: string; className?: string }) {
  const intl = useIntl();
  const mayConnect = useMay()("PUT /api/secrets/:name");
  return (
    <p className={cx("g-hint", className)}>
      {lead}{" "}
      {mayConnect ? (
        <Link className="g-link" to="/settings#assistant">
          {/* i18n: Link after a sentence saying the assistant isn't connected; opens App settings › Assistant. */ intl.formatMessage({ id: "hi2likng", defaultMessage: "Connect it" })}
        </Link>
      ) : (
        /* i18n: After a sentence saying the assistant isn't connected, for someone who may not connect it. Owner is a role. */ intl.formatMessage({ id: "devav8gm", defaultMessage: "Ask an owner to connect it." })
      )}
    </p>
  );
}

/** A compact "Ask" line: the request opens the assistant beside the screen and is sent with this file as its context. */
export function AskBox({ label, context, examples, placeholder, layout, needsBuild = false }: AskBoxProps) {
  const intl = useIntl();
  const [text, setText] = useState("");
  const show = useAssistantPanel((s) => s.show);
  const ready = useAssistantReady();
  const allowBuild = useAllowBuild();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  const ask = (request: string) => {
    const words = request.trim();
    if (!words) return;
    show(needsBuild && allowBuild ? { draft: `${context} ${words}`, mode: "build" } : { send: `${context} ${words}` });
    setText("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(text);
  };

  if (ready === false) {
    return (
      <ConnectAssistant
        className="kit-ask"
        // i18n: Where a box to ask the assistant would be (Forms, Scripts), when no assistant key is set. A link to connect it follows.
        lead={intl.formatMessage({ id: "zkvox2nc", defaultMessage: "The assistant isn’t connected." })}
      />
    );
  }

  return (
    <form className={cx("kit-ask", layout === "line" && "kit-ask--line")} onSubmit={submit} aria-labelledby={`${id}-label`}>
      <span className="kit-ask__field">
        <span id={`${id}-label`} className="kit-ask__label">
          <ProofMark kind="caret" />
          {label}
        </span>
        <input
          ref={input}
          className="g-input g-input--sm kit-ask__input"
          aria-labelledby={`${id}-label`}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button size="sm" type="submit" disabled={!text.trim()}>
          {/* i18n: Button that sends a request to the assistant from the box on Forms and Scripts. Short. */ intl.formatMessage({ id: "iu80x8nm", defaultMessage: "Ask" })}
        </Button>
      </span>
      <span className="kit-ask__chips">
        {layout === "line" ? <span className="kit-ask__try" aria-hidden="true">{/* i18n: Before sample requests for the assistant (chips that fill the box). Short. */ intl.formatMessage({ id: "hu8bwkle", defaultMessage: "Try" })}</span> : null}
        {examples.map((example) => (
          <button key={example} type="button" className="g-chip kit-ask__chip" onClick={() => {
              setText(example);
              input.current?.focus();
            }}>
            {example}
          </button>
        ))}
      </span>
    </form>
  );
}
