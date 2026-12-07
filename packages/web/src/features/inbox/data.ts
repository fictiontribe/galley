/**
 * The inbox's data: cache keys, the live subscription, and the test
 * submission that goes through the real capture address.
 */
import { useEffect, useState } from "react";
import type { CaptureSettings, InboxFilter } from "@galley/core/api";
import type { FormDefinition } from "@galley/core/kit";
import { api } from "@/lib/api";
import { useServerEvent } from "@/lib/events";
import { currentIntl } from "@/lib/intl";
import { invalidate, useQuery } from "@/lib/query";
import { sampleAnswers } from "./summary";

export const inboxKeys = {
  all: (siteId: string) => ["site", siteId, "inbox"] as const,
  forms: (siteId: string) => ["site", siteId, "inbox", "forms"] as const,
  list: (siteId: string, formId: string, filter: InboxFilter, q: string, page: number) => ["site", siteId, "inbox", "list", formId, filter, q, page] as const,
  capture: (siteId: string) => ["site", siteId, "capture"] as const,
};

export function useInboxForms(siteId: string) {
  return useQuery(inboxKeys.forms(siteId), () => api("GET /api/sites/:siteId/inbox", { params: { siteId } }), { enabled: Boolean(siteId) });
}

export function useCaptureSettings(siteId: string) {
  return useQuery(inboxKeys.capture(siteId), () => api("GET /api/sites/:siteId/capture", { params: { siteId } }), { enabled: Boolean(siteId) });
}

/**
 * Keeps every inbox query fresh while the site is open, and remembers which
 * submissions arrived while watching so their rows can slide in.
 */
export function useInboxLive(siteId: string, onAdded?: (id: string, form: string) => void): void {
  useServerEvent("forms.submission", (event) => {
    if (event.siteId !== siteId) return;
    if (event.change === "added") for (const id of event.ids) onAdded?.(id, event.form);
    invalidate(inboxKeys.all(siteId));
  });
}

/** Ids that arrived in the last few seconds. */
export function useFreshIds(siteId: string): ReadonlySet<string> {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useInboxLive(siteId, (id) => {
    setFresh((current) => new Set([...current, id]));
    window.setTimeout(() => setFresh((current) => new Set([...current].filter((item) => item !== id))), 4000);
  });
  useEffect(() => setFresh(new Set()), [siteId]);
  return fresh;
}

export interface TestOutcome {
  ok: boolean;
  /** What the endpoint said, in its own plain words. */
  message: string;
  errors?: Record<string, string>;
}

/**
 * Posts a test submission to the site's capture address from this browser —
 * the same request a visitor's browser makes, through the same checks.
 */
export async function sendTestSubmission(settings: CaptureSettings, formId: string, definition: FormDefinition, openedAt: number): Promise<TestOutcome> {
  const intl = currentIntl();
  const body = {
    form: formId,
    values: sampleAnswers(definition),
    page: {
      url: window.location.origin + "/",
      // i18n: Inbox: the page title a test submission says it was sent from; shows under "Sent from" when the submission is opened.
      title: intl.formatMessage({ id: "hoyrgtq3", defaultMessage: "Test from the inbox" }),
      referrer: "",
    },
    meta: { honeypot: "", elapsedMs: Math.max(Date.now() - openedAt, 1000 * ((definition.spam?.minSeconds ?? 0) + 1)), test: true },
  };
  let response: Response;
  try {
    response = await fetch(settings.captureAddress, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "omit" });
  } catch {
    return {
      ok: false,
      // i18n: Inbox: why a test submission failed: the request didn't get through. The capture address is where the site's forms send submissions.
      message: intl.formatMessage({ id: "nn1fladq", defaultMessage: "The capture address couldn’t be reached from this browser." }),
    };
  }
  const json = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; errors?: Record<string, string> } | null;
  if (response.ok && json?.ok) {
    return {
      ok: true,
      // i18n: Inbox: a test submission went through.
      message: intl.formatMessage({ id: "bku53eyj", defaultMessage: "Test submission received." }),
    };
  }
  if (response.status === 422 && json?.errors) {
    return {
      ok: false,
      // i18n: Inbox: a test submission failed the form's own rules; the fields and why follow in a list.
      message: intl.formatMessage({ id: "trghfwsn", defaultMessage: "The form refused the test answers." }),
      errors: json.errors,
    };
  }
  if (response.status === 429) {
    return {
      ok: false,
      message: json?.message ?? /* i18n: Inbox: a test submission was refused because too many arrived at once (rate limit). */ intl.formatMessage({ id: "fi73hd23", defaultMessage: "Too many submissions in a short time. Wait a minute and try again." }),
    };
  }
  if (response.status === 403) {
    return {
      ok: false,
      /* i18n: Inbox: a test submission was refused because this browser's address (its origin) isn't allowed to send. Capture
         settings is the dialog where allowed addresses are added. */
      message: intl.formatMessage({ id: "lyocp8mb", defaultMessage: "The capture address refused this browser’s address. Add it to the allowed addresses in capture settings." }),
    };
  }
  return {
    ok: false,
    message: json?.message ?? /* i18n: Inbox: a test submission failed with an unexpected answer. {status} is the HTTP status code, such as 500. */ intl.formatMessage({ id: "zmo9kkna", defaultMessage: "The capture address answered {status}." }, { status: String(response.status) }),
  };
}
