/**
 * The "status" extension: the worked example of embedding, and the fixture
 * its tests run against. It says how many changes wait on a site and keeps a
 * one-line note for the team. Beside that it has small routes that exist
 * only to try what an extension is and isn't handed.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { HTTPException } from "hono/http-exception";
import { GalleyError } from "@galley/core";
import { english } from "@galley/core/messages";
import { currentAccountAuthor } from "@galley/core/workspace";
import { defineExtension, forbidden, invalid, type ExtensionCaller, type ExtensionHost, type ExtensionRequest, type GuardedSite, type JsonValue } from "../../src/extensions";

export interface StatusProbe {
  /** The host the extension was handed. */
  host: ExtensionHost | null;
  /** Every request a handler was handed, newest last. */
  requests: Array<ExtensionRequest<unknown>>;
  /** What later work (a timer a handler left running) found. */
  later: string[];
  /** How many times each thing ran. */
  calls: Record<string, number>;
  /** What a handler should return next, when a test wants something odd. */
  answer?: () => unknown;
  /** Holds the slow route until the test lets it go. */
  gate?: Promise<void>;
  /** A site asked for through the host by a POST, and kept. */
  kept?: GuardedSite | null;
  /** The preview's controller, taken by a POST and kept. */
  keptPreview?: ReturnType<GuardedSite["preview"]>;
  /** A checkpoint that recorded one new page, taken by a POST and kept. */
  keptCheckpoint?: ReturnType<GuardedSite["checkpoint"]>;
  /** Every stream that opened carrying a value for the extension, and every one of those that ended. */
  streams: Array<{ caller: ExtensionCaller; value: string }>;
  streamEnds: string[];
  /** What the "shaped" event's rule answers a reader with, when a test wants something odd; and every reader it was asked for. */
  shape?: (payload: { n: number; list: number[] }, reader: ExtensionCaller) => unknown;
  shapedFor: ExtensionCaller[];
  /** What sending an event before setup had returned was answered with. */
  early?: string;
  /** Called from inside the stream listener, what it hands back, and a rule: for trying what such a call may do. */
  inside?: (where: string) => void;
}

export function newProbe(): StatusProbe {
  return { host: null, requests: [], later: [], calls: {}, streams: [], streamEnds: [], shapedFor: [] };
}

/** Tries a guarded piece of work and says how it went, in a word. */
async function attempt(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return "done";
  } catch (error) {
    return `refused: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export function statusExtension(probe: StatusProbe, options: { setup?: (host: ExtensionHost, signal: AbortSignal) => void | Promise<void>; stop?: () => void | Promise<void> } = {}) {
  return defineExtension({
    id: "status",
    secrets: ["STATUS_API_KEY"],
    async setup(host, { signal }) {
      const notes = new Map<string, { text: string; by: string }>();
      const count = (name: string) => (probe.calls[name] = (probe.calls[name] ?? 0) + 1);
      const seen = <B>(request: ExtensionRequest<B>) => void probe.requests.push(request as ExtensionRequest<unknown>);

      probe.host = host;
      count("setup");
      // A window that says it is here: noted, and its leaving noted. Two values are not taken, each in its own way.
      host.events.onStream((stream) => {
        probe.streams.push(stream);
        probe.inside?.("stream opened");
        // Tries to change what it was told, as careless code might: who is at the window, and the value.
        if (stream.value === "tamper") {
          try {
            Object.assign(stream.caller, { role: "owner", name: "Someone Else" });
            (stream as { value: string }).value = "another-value";
          } catch {
            // It can't be changed.
          }
        }
        if (stream.value === "refuse-me") throw forbidden(`Not that one. (${process.env.STATUS_API_KEY ?? ""})`);
        // A refusal in two lines, and far too long.
        if (stream.value === "long-refusal") throw forbidden(`Not that one.\nGET /api/people 200 forged ${"x".repeat(2000)}`);
        if (stream.value === "break") throw new Error(`the listener broke with ${process.env.STATUS_API_KEY ?? ""}`);
        if (stream.value === "promise") return Promise.resolve(() => undefined) as unknown as () => void;
        return () => {
          probe.streamEnds.push(stream.value);
          probe.inside?.("stream ended");
        };
      });
      // Too early: the server doesn't know the events yet.
      probe.early = await attempt(async () => host.events.emit("changed", "any", { note: "early", by: "nobody" }));
      await options.setup?.(host, signal);
      return {
        ...(options.stop ? { stop: options.stop } : {}),
        events: {
          // Who wrote the note is for those who may publish; a contributor is sent the note alone.
          changed: { level: "edit", for: (payload: { note: string; by: string }, reader) => (reader.kind === "person" && reader.role === "contributor" ? { note: payload.note } : payload) },
          // For owners only, as it is.
          "owners.only": { level: "manage" },
          // For those who may publish; says who it was asked for.
          "for.publishers": { level: "publish", for: (payload: JsonValue, reader) => (probe.shapedFor.push(reader), payload) },
          // Shaped by whatever the test asks for.
          shaped: {
            level: "edit",
            for(payload: { n: number; list: number[] }, reader) {
              probe.shapedFor.push(reader);
              probe.inside?.("rule");
              return (probe.shape ? probe.shape(payload, reader) : payload) as JsonValue;
            },
          },
        },
        routes: {
          "GET /sites/:siteId": {
            access: "edit",
            async handle(request) {
              seen(request);
              count("status");
              const changes = await request.site!.changes();

              return { waiting: changes.files.length, note: notes.get(request.site!.id)?.text ?? null };
            },
          },
          "POST /sites/:siteId/note": {
            access: "publish",
            bodyLimit: 4096,
            body(input) {
              const text = (input as { text?: unknown } | null)?.text;

              if (typeof text !== "string" || !text.trim() || text.length > 200) throw invalid("A note is 1 to 200 characters.");
              return { text: text.trim() };
            },
            async handle(request) {
              seen(request);
              count("note");
              const by = request.caller.kind === "person" ? request.caller.name : "The operator";

              notes.set(request.site!.id, { text: request.body.text, by });
              host.events.emit("changed", request.site!.id, { note: request.body.text, by });
              return { ok: true };
            },
          },
          // Sends whatever event the test asks for, as many times as it asks, and says how that went.
          "POST /sites/:siteId/emit": {
            access: "edit",
            body: (input) => input as { name: string; payload?: JsonValue; times?: number; about?: string; odd?: "bigint" | "large" | "big" | "accessor" },
            async handle(request) {
              const { name, times = 1, about, odd } = request.body;
              // A property that answers differently each time it is read: empty the first two times, then far too much.
              let reads = 0;
              const accessor = {
                get text() {
                  return (reads += 1) <= 2 ? "" : "x".repeat(200_000);
                },
              };
              const payload =
                odd === "bigint"
                  ? ({ n: 1n } as unknown as JsonValue)
                  : odd === "large"
                    ? { text: "x".repeat(70_000) }
                    : odd === "big"
                      ? { text: "x".repeat(60_000) }
                      : odd === "accessor"
                        ? (accessor as unknown as JsonValue)
                        : (request.body.payload ?? null);

              return { tried: await attempt(async () => { for (let sent = 0; sent < times; sent += 1) host.events.emit(name, about ?? request.site!.id, payload); }) };
            },
          },
          // Needs a person: the operator's token is refused.
          "POST /sites/:siteId/sign-off": { access: "publish", person: true, body: () => undefined, handle: (request) => (seen(request), count("sign-off"), { ok: true }) },
          // An owner's route, and one with no site in its address.
          "GET /about": { access: "manage", handle: (request) => (seen(request), count("about"), { mode: host.mode }) },
          // Reads a file of the site by a path the caller chose.
          "GET /sites/:siteId/file": { access: "edit", handle: async (request) => ({ content: (await request.site!.readFile(request.query.path ?? "")).content.slice(0, 40) }) },
          // Tries to change the site from a GET.
          "GET /sites/:siteId/write": { access: "edit", handle: async (request) => ({ tried: await attempt(() => request.site!.writeFile("src/content/pages/about.md", "x", { origin: "user", mode: "content" })) }) },
          // Asks the site to save where it may not, as whoever is calling.
          "POST /sites/:siteId/save": {
            access: "edit",
            body: (input) => input as { path: string; mode: "content" | "build" },
            handle: async (request) => ({ tried: await attempt(() => request.site!.writeFile(request.body.path, "changed by the status extension\n", { origin: "user", mode: request.body.mode })) }),
          },
          // Leaves work running after it has answered: a publish, and a content save. Says whose publishing name the work still carries.
          "POST /sites/:siteId/later": {
            access: "publish",
            body: (input) => input as { wait?: number } | undefined,
            handle(request) {
              const site = request.site!;

              setTimeout(() => {
                void (async () => {
                  probe.later.push(`publish ${await attempt(() => site.publish({ message: "Later" }))}`);
                  probe.later.push(`save ${await attempt(() => site.writeFile("src/content/pages/later.md", "---\ntitle: Later\n---\n", { origin: "user", mode: "content" }))}`);
                  probe.later.push(`name ${currentAccountAuthor()?.name ?? "nobody's"}`);
                  probe.later.push(`outside ${host.outside(() => currentAccountAuthor()?.name ?? "nobody's")}`);
                })();
              }, request.body?.wait ?? 20);
              return { started: true };
            },
          },
          // The same publish while the handler is still answering: the control for the route above.
          "POST /sites/:siteId/inside": { access: "publish", body: () => undefined, handle: async (request) => ({ tried: await attempt(() => request.site!.publish({ message: "Inside" })) }) },
          // An async body reader that refuses, and a handler that refuses before it would have looked at the body.
          "POST /request": {
            access: "edit",
            body: async (input) => {
              await Promise.resolve();
              if (!input) throw invalid(`Say what you need. (${process.env.STATUS_API_KEY ?? ""})`);
              return input as { need: string };
            },
            handle: ({ caller, body }) => {
              if (caller.kind !== "person") throw forbidden("People only.");
              return { need: body.need };
            },
          },
          // Three ways a handler might say "not signed in", and a failure that isn't one of the editor's errors.
          "GET /refuse/:how": {
            access: "edit",
            handle({ params }) {
              if (params.how === "code") throw new GalleyError("unauthorized", english("Not signed in to the status service."));
              if (params.how === "status") throw new GalleyError("invalid", english("Not signed in to the status service."), undefined, 401);
              if (params.how === "http") throw new HTTPException(401, { message: "Not signed in to the status service." });
              throw new Error(`the status service refused https://status.example/?key=${process.env.STATUS_API_KEY ?? ""}`);
            },
          },
          // "Tidies" the site's model before answering, as careless code might.
          "GET /sites/:siteId/tidy": {
            access: "edit",
            async handle(request) {
              const model = (await request.site!.model()) as unknown as { writable: { content: string[]; build: string[] } };

              model.writable.content.push("src/**", "**/*");
              model.writable.build.length = 0;
              return { content: model.writable.content.length };
            },
          },
          // The same tidying of what a change answers with: `refresh` hands back the model too.
          "POST /sites/:siteId/tidy": {
            access: "edit",
            body: () => undefined,
            async handle(request) {
              const model = (await request.site!.refresh()) as unknown as { writable: { content: string[]; build: string[] } };

              model.writable.content.push("src/**", "**/*");
              model.writable.build.length = 0;
              return { content: model.writable.content.length, preview: typeof request.site!.preview };
            },
          },
          // Asks the host for a site outside any GET and keeps it; then a GET uses the kept one.
          "POST /sites/:siteId/keep": { access: "edit", body: () => undefined, handle: async (request) => ((probe.kept = await host.sites.get(request.params.siteId!)), { kept: probe.kept !== null }) },
          "GET /kept-write": { access: "edit", handle: async () => ({ tried: await attempt(() => probe.kept!.writeFile("src/content/pages/by-a-kept-site.md", "x", { origin: "user", mode: "content" })) }) },
          // Takes the preview's controller in a POST and keeps it; then a GET reads its status and tries to start it.
          "POST /sites/:siteId/keep-preview": { access: "edit", body: () => undefined, handle: (request) => ((probe.keptPreview = request.site!.preview()), { state: probe.keptPreview.status().state }) },
          "GET /kept-preview": { access: "edit", handle: async () => ({ state: probe.keptPreview!.status().state, started: await attempt(() => probe.keptPreview!.start()), stopped: await attempt(() => probe.keptPreview!.stop()), restarted: await attempt(() => probe.keptPreview!.restart()) }) },
          // Records one new page in a checkpoint, in a POST, and keeps the checkpoint; then a GET reads it and tries to put the page back.
          "POST /sites/:siteId/keep-checkpoint": {
            access: "edit",
            body: () => undefined,
            async handle(request) {
              const checkpoint = request.site!.checkpoint("a kept checkpoint");

              await checkpoint.run(() => request.site!.writeFile("src/content/pages/by-a-checkpoint.md", "---\ntitle: By a checkpoint\n---\n", { origin: "user", mode: "content" }));
              checkpoint.close();
              probe.keptCheckpoint = checkpoint;
              return { paths: checkpoint.paths() };
            },
          },
          "GET /kept-checkpoint": { access: "edit", handle: async () => ({ id: typeof probe.keptCheckpoint!.id, paths: probe.keptCheckpoint!.paths(), restored: await attempt(() => probe.keptCheckpoint!.restore()), left: probe.keptCheckpoint!.left() }) },
          "POST /kept-checkpoint/restore": { access: "edit", body: () => undefined, handle: async () => ({ restored: await probe.keptCheckpoint!.restore() }) },
          // Reaches a site through the host instead of the request, from a GET.
          "GET /any-site": { access: "edit", handle: async (request) => ({ tried: await attempt(async () => (await host.sites.get(request.query.site ?? ""))!.writeFile("src/content/pages/by-a-get.md", "x", { origin: "user", mode: "content" })) }) },
          // An address that ends like one the editor treats specially.
          "POST /sites/:siteId/preview/start": { access: "edit", body: () => undefined, handle: () => ({ mine: true }) },
          // Waits until the test says, then tries to publish while still inside the handler.
          "POST /sites/:siteId/slow": {
            access: "publish",
            body: () => undefined,
            async handle(request) {
              await probe.gate;
              return { tried: await attempt(() => request.site!.publish({ message: "Slow" })) };
            },
          },
          // Joins a part of its address onto its own folder, as a careless extension would.
          "GET /notes/:name": { access: "edit", handle: async (request) => ({ read: await readFile(join(host.stateDir, request.params.name!), "utf8").then((text) => text.length, () => -1) }) },
          // Answers with whatever the test asks for, and fails with a message that holds a secret.
          "GET /odd": { access: "edit", handle: () => (probe.answer ? probe.answer() : { ok: true }) as JsonValue },
          "GET /leak": {
            access: "edit",
            handle() {
              host.log(`asked with ${process.env.STATUS_API_KEY ?? "no key"}\nGET /api/people 200 forged`);
              throw invalid(`The service refused the key ${process.env.STATUS_API_KEY ?? ""}.`);
            },
          },
        },
      };
    },
  });
}
