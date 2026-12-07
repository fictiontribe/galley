import { useState } from "react";
import { useIntl } from "react-intl";
import type { ScriptEntry } from "@galley/core/kit";
import { Button, Field, IconButton, Input, SegmentedControl } from "@/ui";
import { useEdits } from "@/features/forms/file/hooks";
import { message, type Descriptor } from "@/lib/intl";
import { pageVerdict, scopeOf, type PageScope } from "./logic/match";

const SCOPES: Array<{ value: PageScope; label: Descriptor }> = [
  { value: "everywhere", label: /* i18n: An open script's Pages choice: load it on every page. Short (a segmented control). */ message({ id: "foie0jr0", defaultMessage: "Every page" }) },
  { value: "only", label: /* i18n: An open script's Pages choice: load it only on the pages listed. Short (a segmented control). */ message({ id: "bcuqze1r", defaultMessage: "Only these" }) },
  { value: "except", label: /* i18n: An open script's Pages choice: load it on every page except those listed. Short (a segmented control). */ message({ id: "rh9tdts6", defaultMessage: "All except" }) },
];

function Checker({ entry }: { entry: Pick<ScriptEntry, "include" | "exclude"> }) {
  const intl = useIntl();
  const [address, setAddress] = useState("");
  const verdict = address.trim() ? pageVerdict(entry, address) : null;
  return (
    <Field
      // i18n: Label of the box in an open script where a page address is typed to see whether the script loads there.
      label={intl.formatMessage({ id: "btvglrq3", defaultMessage: "Try an address" })}
      hint={verdict ? undefined : /* i18n: Hint under “Try an address” in an open script. */ intl.formatMessage({ id: "fp0q16th", defaultMessage: "Type a page address to see whether this script loads there." })}
    >
      <Input mono size="sm" placeholder={/* i18n-ignore: a sample page address */ "/pricing/teams/"} value={address} onChange={(event) => setAddress(event.target.value)} />
      {verdict ? (
        <p className={verdict.loads ? "kit-verdict kit-verdict--yes" : "kit-verdict kit-verdict--no"} role="status">
          {verdict.because
            ? verdict.loads
              ? /* i18n: Result of “Try an address”: the script loads on the address typed. {pattern} is the page address pattern that matched, such as /pricing/*. */ intl.formatMessage(
                  { id: "lg29vfk8", defaultMessage: "Loads here — matches {pattern}" },
                  { pattern: verdict.because.pattern },
                )
              : /* i18n: Result of “Try an address”: the script doesn't load on the address typed. {pattern} is the page address pattern that matched, such as /admin/**. */ intl.formatMessage(
                  { id: "pklafpzp", defaultMessage: "Doesn’t load here — matches {pattern}" },
                  { pattern: verdict.because.pattern },
                )
            : verdict.loads
              ? /* i18n: Result of “Try an address”: the script loads on the address typed, as it loads on every page. */ intl.formatMessage({ id: "j77lzx90", defaultMessage: "Loads here — it loads on every page" })
              : /* i18n: Result of “Try an address”: the script doesn't load on the address typed, as none of its page address patterns matches. */ intl.formatMessage({
                  id: "mtsat4j6",
                  defaultMessage: "Doesn’t load here — no pattern matches",
                })}
        </p>
      ) : null}
    </Field>
  );
}

/** Where a script loads: every page, only some, or all but some — with path patterns and a checker. */
export function PagesEditor({ index, entry }: { index: number; entry: ScriptEntry }) {
  const intl = useIntl();
  const edits = useEdits();
  const stored = scopeOf(entry);
  const [intended, setIntended] = useState<PageScope | null>(null);
  const scope = stored === "everywhere" && intended ? intended : stored;
  const key = scope === "except" ? "exclude" : "include";
  const patterns = (scope === "except" ? entry.exclude : entry.include) ?? [];
  const path = ["scripts", index, key];

  const choose = (next: PageScope) => {
    setIntended(next);
    if (next === scope) return;
    const current = patterns.filter((pattern) => pattern.trim());
    if (next === "everywhere") {
      edits.apply(...(entry.include ? [{ op: "unset" as const, path: ["scripts", index, "include"] }] : []), ...(entry.exclude ? [{ op: "unset" as const, path: ["scripts", index, "exclude"] }] : []));
      return;
    }
    if (current.length === 0) return;
    const to = next === "except" ? "exclude" : "include";
    edits.apply({ op: "unset", path: ["scripts", index, key] }, { op: "set", path: ["scripts", index, to], value: current });
  };
  const shown = patterns.length > 0 ? patterns : scope === "everywhere" ? [] : [""];

  return (
    <div className="kit-insp__group">
      <Field label={/* i18n: Label of the choice of the pages an open script loads on. */ intl.formatMessage({ id: "vaz7fw6t", defaultMessage: "Pages" })} group>
        <SegmentedControl
          label={/* i18n: Label of the choice of the pages an open script loads on. */ intl.formatMessage({ id: "b76tu82p", defaultMessage: "Pages" })}
          options={SCOPES.map((option) => ({ value: option.value, label: intl.formatMessage(option.label) }))}
          value={scope}
          onChange={choose}
        />
      </Field>
      {scope !== "everywhere" ? (
        <Field
          label={
            scope === "only"
              ? /* i18n: Label over the list of page address patterns a script loads on (Pages: Only these). */ intl.formatMessage({ id: "x6se8yab", defaultMessage: "Load only on" })
              : /* i18n: Label over the list of page address patterns a script doesn't load on (Pages: All except). */ intl.formatMessage({ id: "obeqh989", defaultMessage: "Don’t load on" })
          }
          group
          // i18n: Hint under the list of page address patterns of a script. * and ** are typed as they are; /blog/* and /docs/** are samples.
          hint={intl.formatMessage({ id: "o3gxcuvc", defaultMessage: "A page address per line. * stands for one part of the address (/blog/*), ** for any number (/docs/**)." })}
        >
          <ul className="kit-patterns">
            {shown.map((pattern, at) => (
              <li key={at} className="kit-pattern">
                <Input
                  mono
                  size="sm"
                  // i18n: Screen reader label of one page address pattern in a script's list. {position} is its number in the list.
                  aria-label={intl.formatMessage({ id: "er7fxke3", defaultMessage: "Page pattern {position}" }, { position: at + 1 })}
                  placeholder={/* i18n-ignore: a sample page address pattern */ "/pricing/*"}
                  value={pattern}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (patterns.length === 0) edits.type(path, value ? [value] : undefined);
                    else edits.type([...path, at], value, true);
                  }}
                  onBlur={(event) => {
                    // An address left empty would mean "the home page"; take it out instead.
                    if (event.target.value.trim() === "" && patterns.length > 0) {
                      edits.apply(patterns.length === 1 ? { op: "unset", path } : { op: "remove", path, index: at });
                      return;
                    }
                    edits.commit(path);
                    edits.commit([...path, at]);
                  }}
                />
                {patterns.length > 0 ? (
                  <IconButton
                    icon="close"
                    label={
                      pattern
                        ? /* i18n: Label of the button (a cross) that removes a page address pattern from a script's list. {pattern} is the pattern, such as /pricing/*. */ intl.formatMessage(
                            { id: "m1xwt9et", defaultMessage: "Remove {pattern}" },
                            { pattern },
                          )
                        : /* i18n: Label of the button (a cross) that removes an empty page address pattern from a script's list. */ intl.formatMessage({ id: "jrd7xh5g", defaultMessage: "Remove pattern" })
                    }
                    onClick={() => edits.apply(patterns.length === 1 ? { op: "unset", path } : { op: "remove", path, index: at })}
                  />
                ) : null}
              </li>
            ))}
          </ul>
          {patterns.length > 0 ? (
            <Button size="sm" variant="secondary" icon="plus" onClick={() => edits.apply({ op: "insert", path, index: patterns.length, value: "" })}>
              {/* i18n: Button that adds a page address pattern to a script's list. */ intl.formatMessage({ id: "vn6sbm6v", defaultMessage: "Add an address" })}
            </Button>
          ) : null}
        </Field>
      ) : null}
      <Checker entry={entry} />
    </div>
  );
}
