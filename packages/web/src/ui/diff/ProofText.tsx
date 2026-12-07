import type { ReactNode } from "react";
import { useIntl, type IntlShape } from "react-intl";
import { cx } from "../cx";
import { richParts, type InlineStyle, type RichPart } from "./inlineMarkdown";
import type { ProofPart } from "./wordDiff";
import "./diff.css";

export interface ProofTextProps {
  parts: ProofPart[];
  /** Plain marks (no caret or dele glyph) for dense rows such as source lines. */
  plain?: boolean;
  /** Draw the marks in when they first appear. */
  inkIn?: boolean;
  /**
   * Show inline Markdown as it reads (emphasis, link text with its address
   * beside it) instead of the stored markers. The marks stay exact.
   */
  markdown?: boolean;
  className?: string;
}

/** Leading and trailing spaces stay outside a mark, so the caret sits on the word. */
function split(text: string): [string, string, string] {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return match ? [match[1] ?? "", match[2] ?? "", match[3] ?? ""] : ["", text, ""];
}

/** What a screen reader hears before inserted and struck text. */
interface MarkWords {
  added: string;
  removed: string;
}

function markWords(intl: IntlShape): MarkWords {
  return {
    // i18n: Screen reader word before text that was added, inside a proofed change (the text follows after a space).
    added: intl.formatMessage({ id: "jk9fwjyw", defaultMessage: "Added:" }),
    // i18n: Screen reader word before text that was removed, inside a proofed change (the text follows after a space).
    removed: intl.formatMessage({ id: "wzz1kiqm", defaultMessage: "Removed:" }),
  };
}

function mark(part: Extract<ProofPart, { kind: "ins" | "del" }>, key: number, plain: boolean, inkIn: boolean, words: MarkWords): ReactNode {
  const [lead, core, trail] = split(part.text);
  if (!core) return part.kind === "ins" ? part.text : null;
  const ink = inkIn ? "g-ink-in" : undefined;
  const node =
    part.kind === "ins" ? (
      <ins className={cx("g-ins", plain && "g-ins--plain", ink)}>
        <span className="g-sr">{words.added} </span>
        {core}
      </ins>
    ) : (
      <del className={cx("g-del", plain && "g-del--plain", ink)}>
        <span className="g-sr">{words.removed} </span>
        {core}
      </del>
    );
  return (
    <span key={key}>
      {lead}
      {node}
      {trail}
    </span>
  );
}

function styled(text: string, style: InlineStyle, stored: boolean | undefined): ReactNode {
  if (stored) return <span className="g-mono ui-md-stored">{text}</span>;
  let node: ReactNode = text;
  if (style.code) node = <code className="ui-md-code">{node}</code>;
  if (style.address) node = <span className="ui-md-address">{node}</span>;
  if (style.link) node = <span className="ui-md-link">{node}</span>;
  if (style.em) node = <em>{node}</em>;
  if (style.strong) node = <strong>{node}</strong>;
  return node;
}

function richMark(part: Exclude<RichPart, { kind: "gap" }>, key: number, plain: boolean, inkIn: boolean, words: MarkWords): ReactNode {
  const [lead, core, trail] = split(part.text);
  if (!core) return part.kind === "ins" ? <span key={key}>{part.text}</span> : null;
  const ink = inkIn ? "g-ink-in" : undefined;
  const inner = styled(core, part.style, part.stored);
  const node =
    part.kind === "ins" ? (
      <ins className={cx("g-ins", plain && "g-ins--plain", ink)}>
        <span className="g-sr">{words.added} </span>
        {inner}
      </ins>
    ) : (
      <del className={cx("g-del", plain && "g-del--plain", ink)}>
        <span className="g-sr">{words.removed} </span>
        {inner}
      </del>
    );
  return (
    <span key={key}>
      {lead}
      {node}
      {trail}
    </span>
  );
}

function Gap({ words }: { words: number }) {
  const intl = useIntl();
  return (
    <span
      className="ui-proof__gap"
      title={intl.formatMessage(
        // i18n: Tooltip of the “…” that stands for unchanged words left out of a proofed change.
        { id: "goa0v89f", defaultMessage: "{count, plural, one {# unchanged word} other {# unchanged words}}" },
        { count: words },
      )}
    >
      <span aria-hidden="true"> … </span>
      <span className="g-sr">
        {intl.formatMessage(
          // i18n: What a screen reader hears for the “…” that stands for unchanged words left out of a proofed change, in brackets.
          { id: "tx0cf3kk", defaultMessage: "{count, plural, one {(# unchanged word)} other {(# unchanged words)}}" },
          { count: words },
        )}
      </span>
    </span>
  );
}

/** Text proofed in place: insertions underlined with a caret, deletions struck with a dele, folds as “…”. */
export function ProofText({ parts, plain = false, inkIn = false, markdown = false, className }: ProofTextProps) {
  const words = markWords(useIntl());
  if (markdown) {
    return (
      <span className={cx("ui-proof", "ui-proof--rendered", className)}>
        {richParts(parts).map((part, index) => {
          if (part.kind === "gap") return <Gap key={index} words={part.words} />;
          if (part.kind === "same") return <span key={index}>{styled(part.text, part.style, part.stored)}</span>;
          return richMark(part, index, plain, inkIn, words);
        })}
      </span>
    );
  }
  return (
    <span className={cx("ui-proof", className)}>
      {parts.map((part, index) => {
        if (part.kind === "same") return <span key={index}>{part.text}</span>;
        if (part.kind === "gap") return <Gap key={index} words={part.words} />;
        return mark(part, index, plain, inkIn, words);
      })}
    </span>
  );
}
