/**
 * Embedding the editor: a program that starts this server can add API
 * routes of its own when it is built. Experimental (types.ts).
 *
 *   import { startServer } from "@galley/server";
 *   import { defineExtension, invalid } from "@galley/server/extensions";
 *
 *   const status = defineExtension({ id: "status", setup: () => ({ routes: { … } }) });
 *   await startServer({ mode: "hosted", extensions: [status] });
 */
export { defineExtension, ExtensionError, EXTENSION_BODY_LIMIT, EXTENSION_EVENT_BYTES, EXTENSION_EVENT_BYTES_A_SECOND, EXTENSION_EVENTS_A_SECOND, EXTENSION_PREFIX, STREAM_MISSED, STREAM_REFUSED } from "./declare";
export { forbidden, invalid, notFound } from "./refusals";
export type { ExtensionAccess, ExtensionCaller, ExtensionEventRule, ExtensionEvents, ExtensionHooks, ExtensionHost, ExtensionStream, ExtensionParts, ExtensionPeople, ExtensionRequest, ExtensionRoute, GuardedSite, JsonValue, ServerExtension, SessionRef } from "./types";
export type { AssistantTurnNotice } from "@galley/core/ai";
export type { SiteActivityNotice, SiteActor, SiteFileWriteNotice } from "@galley/core/site";
