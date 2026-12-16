import { useEffect, useId, useState } from "react";
import { useIntl } from "react-intl";
import type { SearchHit } from "@galley/core/types";
import { api, rawFileUrl } from "@/lib/api";
import { MediaPicker } from "@/features/media/MediaPicker";
import { documentSource } from "@/features/media/mediaPaths";
import { Icon, IconButton, Input } from "@/ui";
import { useForm } from "../form/context";
import { asText, useBinding } from "./binding";
import { placeholderFor, type FieldProps } from "./common";
import { FieldShell } from "./FieldShell";
import { useNameOf } from "@/lib/names";

const SEARCH_DELAY_MS = 250;

/** Pages whose address or title matches what's typed, for the suggestions list. */
function usePageSuggestions(siteId: string, typed: string, active: boolean): SearchHit[] {
  const [hits, setHits] = useState<SearchHit[]>([]);
  useEffect(() => {
    const query = typed.replace(/^\/+|\/+$/g, "").replace(/[-/]+/g, " ").trim();
    if (!active || /^[a-z]+:/i.test(typed) || query.length < 2) {
      setHits([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api("GET /api/sites/:siteId/search", { params: { siteId }, query: { q: query, limit: 12 }, signal: controller.signal })
        .then((found) => {
          const seen = new Set<string>();
          setHits(found.filter((hit) => hit.url && !seen.has(hit.url) && seen.add(hit.url)).slice(0, 8));
        })
        .catch(() => setHits([]));
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [siteId, typed, active]);
  return hits;
}

/** `url`: an address, with pages of this site suggested, a file from media to choose or upload, and a way to open it. */
export function UrlField({ field, path, showKey }: FieldProps) {
  const intl = useIntl();
  const { siteId, media, preview } = useForm();
  const { value, change, commit, focus } = useBinding(field, path);
  const { change: set } = useBinding(field, path, true);
  const [active, setActive] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const text = asText(value);
  const hits = usePageSuggestions(siteId, text, active);
  const name = useNameOf();
  const listId = useId();
  const file = documentSource(text, media, (repoPath) => rawFileUrl(siteId, repoPath));
  // i18n: Button beside a link to a document in the site's media (tooltip and screen reader name): open the file, or save it.
  const openFile = intl.formatMessage({ id: "lg92apwj", defaultMessage: "Open the file" });
  const external = /^https?:\/\//i.test(text);
  const internal = text.startsWith("/") && !text.startsWith("//");

  return (
    <>
      <FieldShell field={field} path={path} showKey={showKey}>
        <span className="app-url">
          <Input
            value={text}
            list={listId}
            placeholder={placeholderFor(field) ?? /* i18n-ignore: a sample address */ "/contact/"}
            onChange={(event) => change(event.target.value)}
            onFocus={() => {
              setActive(true);
              focus();
            }}
            onBlur={() => {
              setActive(false);
              commit();
            }}
          />
          <datalist id={listId}>
            {hits.map((hit) => (
              <option key={hit.url} value={hit.url ?? ""}>
                {name(hit)}
              </option>
            ))}
          </datalist>
          <IconButton icon="upload" label={/* i18n: Button beside a link field (tooltip and screen reader name): pick a file from the site's media, or upload one, and link to it. */ intl.formatMessage({ id: "scmkqffr", defaultMessage: "Choose or upload a file" })} aria-haspopup="dialog" onClick={() => setChoosing(true)} />
          {file ? (
            <a
              className="g-btn g-btn--quiet g-btn--sm g-btn--icon"
              href={file}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={openFile}
              title={openFile}
            >
              <Icon name="external" />
            </a>
          ) : external ? (
            <a
              className="g-btn g-btn--quiet g-btn--sm g-btn--icon"
              href={text}
              target="_blank"
              rel="noreferrer noopener"
              // i18n: Screen reader name of the button beside a link field that opens the link. {url} is the link.
              aria-label={intl.formatMessage({ id: "ns1snh06", defaultMessage: "Open {url} in a new tab" }, { url: text })}
              // i18n: Tooltip of the button beside a link field that opens the link.
              title={intl.formatMessage({ id: "vdr1t2j1", defaultMessage: "Open in a new tab" })}
            >
              <Icon name="external" />
            </a>
          ) : internal ? (
            <IconButton icon="eye" label={/* i18n: Button beside a link to a page of this site (tooltip and screen reader name): show that page in the preview. */ intl.formatMessage({ id: "e4b823t8", defaultMessage: "Show in the preview" })} onClick={() => preview(text.split("#")[0] ?? text)} />
          ) : null}
        </span>
      </FieldShell>
      {choosing ? <MediaPicker siteId={siteId} open kind="all" current={text} onClose={() => setChoosing(false)} onPick={(url) => set(url)} /> : null}
    </>
  );
}
