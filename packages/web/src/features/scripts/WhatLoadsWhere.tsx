import { useMemo, useState } from "react";
import { useIntl } from "react-intl";
import type { ScriptsConfig } from "@galley/core/kit";
import { Field, Input } from "@/ui";
import { LOAD_WORDS } from "./logic/entries";
import { loadsAt } from "./logic/loads";
import { normalizePath } from "./logic/match";

/** Pick or type a page address and see which scripts load there, in order, and what each waits for. */
export function WhatLoadsWhere({ config, suggestions }: { config: ScriptsConfig; suggestions: readonly string[] }) {
  const intl = useIntl();
  const [address, setAddress] = useState("/");
  const result = useMemo(() => loadsAt(config, address || "/"), [config, address, intl]);
  const path = normalizePath(address || "/");
  return (
    <section className="g-block kit-where" aria-labelledby="where-title">
      <header className="g-block__head">
        <h2 id="where-title" className="app-section__title">
          {/* i18n: Scripts: heading of the card where a page address is typed to see which scripts load there. */ intl.formatMessage({ id: "jveqf2nr", defaultMessage: "What loads where" })}
        </h2>
      </header>
      <div className="g-block__body">
        <Field label={/* i18n: Scripts, What loads where: label of the box for a page address. */ intl.formatMessage({ id: "z254xt0a", defaultMessage: "Page address" })}>
          <Input mono value={address} onChange={(event) => setAddress(event.target.value)} placeholder={/* i18n-ignore: a sample page address */ "/pricing/"} />
        </Field>
        {suggestions.length ? (
          <div className="kit-where__chips">
            {suggestions.map((suggestion) => (
              <button key={suggestion} type="button" className="g-chip" onClick={() => setAddress(suggestion)} aria-pressed={normalizePath(suggestion) === path}>
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}
        <div role="status" aria-live="polite">
          {result.loads.length === 0 ? (
            <p className="g-hint">{/* i18n: Scripts, What loads where: no script loads on the address. {path} is the page address, such as /pricing. */ intl.formatMessage({ id: "qtao9pjh", defaultMessage: "No scripts load on {path}." }, { path })}</p>
          ) : (
            <ol className="kit-where__list">
              {result.loads.map((item) => (
                <li key={item.index} className="kit-where__item">
                  <span className="kit-where__name">{item.name}</span>
                  <span className="kit-where__facts">
                    {intl.formatMessage(LOAD_WORDS[item.load].label)}
                    {" · "}
                    {item.waitsFor ?? /* i18n: Scripts, What loads where: the script loads without the visitor's agreement. Short. */ intl.formatMessage({ id: "f0tk9mlv", defaultMessage: "No agreement needed" })}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {result.skipped.length > 0 ? (
            <details className="app-details">
              <summary>{/* i18n: Scripts, What loads where: opens the list of the scripts that don't load on the address. {count} is how many. */ intl.formatMessage({ id: "v81qt29j", defaultMessage: "Not loaded here ({count, number})" }, { count: result.skipped.length })}</summary>
              <ul className="kit-where__skipped">
                {result.skipped.map((item) => (
                  <li key={item.index}>
                    <b>{item.name}</b> <span className="g-muted">{item.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </div>
    </section>
  );
}
