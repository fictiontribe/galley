import { useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMay } from "@/lib/may";
import { Button, ProofMark } from "@/ui";
import { cx } from "@/ui/cx";
import { useAllowBuild, useAssistantPanel, useAssistantReady } from "./assistant";

export interface AskBoxProps {
  /** What the request is about, for the box's label ("this form"). */
  subject: string;
  /** Prefixed to the request so the assistant knows which file it's about. */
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
  const mayConnect = useMay()("PUT /api/secrets/:name");
  return (
    <p className={cx("g-hint", className)}>
      {lead}{" "}
      {mayConnect ? (
        <Link className="g-link" to="/settings#assistant">
          Connect it
        </Link>
      ) : (
        "Ask an owner to connect it."
      )}
    </p>
  );
}

/** A compact "Ask" line: the request opens the assistant beside the screen and is sent with this file as its context. */
export function AskBox({ subject, context, examples, placeholder, layout, needsBuild = false }: AskBoxProps) {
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

  if (ready === false) return <ConnectAssistant className="kit-ask" lead="The assistant isn’t connected." />;

  return (
    <form className={cx("kit-ask", layout === "line" && "kit-ask--line")} onSubmit={submit} aria-labelledby={`${id}-label`}>
      <span className="kit-ask__field">
        <span id={`${id}-label`} className="kit-ask__label">
          <ProofMark kind="caret" />
          Ask about {subject}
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
          Ask
        </Button>
      </span>
      <span className="kit-ask__chips">
        {layout === "line" ? <span className="kit-ask__try" aria-hidden="true">Try</span> : null}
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
