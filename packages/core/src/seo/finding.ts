/** Building findings from the catalogue, so every one carries its kind, severity, reason and source. */
import { speak } from "../messages/language";
import { checkCodes, spec, type CheckCode, type Spec } from "./catalog";
import { sourceRef } from "./sources";
import type { CheckInfo, Evidence, Finding, FixProposal, WriteKind } from "./types";
import type { FieldPath } from "../types";

export interface FindingInput {
  /** Distinguishes several findings of one code on one page (an image, a link). */
  key?: string;
  scope?: "page" | "site";
  path?: string;
  url?: string | null;
  pageTitle?: string;
  field?: FieldPath | null;
  fieldLabel?: string;
  evidence?: Evidence;
  fix?: FixProposal | null;
  write?: WriteKind | null;
  rendered?: boolean;
  /** Replaces the catalogue's one-line title with a more specific one. */
  title?: string;
  /** Replaces the catalogue's severity (a page that matters more). */
  severity?: Finding["severity"];
}

export function findingId(code: string, where: string, key?: string): string {
  return `${code}:${where}${key ? `:${key}` : ""}`;
}

export function finding(code: CheckCode, input: FindingInput): Finding {
  const entry = spec(code);
  const where = input.path ?? input.url ?? "site";

  return {
    id: findingId(code, where, input.key),
    code,
    group: entry.group,
    severity: input.severity ?? entry.severity,
    kind: entry.kind,
    title: input.title ?? speak(entry.title),
    why: speak(entry.why),
    ...(entry.source ? { source: sourceRef(entry.source, speak) } : {}),
    scope: input.scope ?? (input.path || input.url ? "page" : "site"),
    ...(input.path ? { path: input.path } : {}),
    ...(input.url !== undefined ? { url: input.url } : {}),
    ...(input.pageTitle ? { pageTitle: input.pageTitle } : {}),
    ...(input.field ? { field: input.field } : {}),
    ...(input.fieldLabel ? { fieldLabel: input.fieldLabel } : {}),
    evidence: input.evidence ?? {},
    ...(input.fix ? { fix: input.fix } : {}),
    ...(input.write ? { write: input.write } : {}),
    rendered: input.rendered ?? false,
  };
}

/** The whole catalogue, as the screen and the docs show it, in the language of the work in progress. */
export function checkCatalogue(): CheckInfo[] {
  return checkCodes().map((code) => {
    const entry: Spec = spec(code);

    return {
      code,
      group: entry.group,
      severity: entry.severity,
      kind: entry.kind,
      needsRender: entry.needsRender,
      ...(entry.network ? { network: true } : {}),
      title: speak(entry.title),
      why: speak(entry.why),
      ...(entry.source ? { source: sourceRef(entry.source, speak) } : {}),
    };
  });
}

const SEVERITY_RANK: Record<Finding["severity"], number> = { must: 0, should: 1, idea: 2 };

export function sortFindings(list: Finding[]): Finding[] {
  return [...list].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.group.localeCompare(b.group) || (a.url ?? a.path ?? "").localeCompare(b.url ?? b.path ?? "") || a.id.localeCompare(b.id));
}
