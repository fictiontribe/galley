/**
 * Choosing the language of the app's own screens and keeping it in step, for
 * the Language setting (App settings in local mode, Your account on a hosted
 * install). The decisions are lib/language.ts and the words lib/intl.ts; this
 * is where they meet the store, the server and the browser. Mirrors
 * app/theme.ts.
 */
import type { Settings } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { currentIntl, showLanguage, startIn } from "@/lib/intl";
import { PSEUDO_FLAG, languageKeeper, pseudoOffered, resolveLanguage, type AppLanguage } from "@/lib/language";
import { setQueryData } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { keys } from "@/lib/sync";

function browserLanguages(): readonly string[] {
  return typeof navigator === "undefined" ? [] : navigator.languages;
}

/** What the app opens in: the choice this browser last knew of, else the browser's own languages, else English. */
export function initialLanguage(): AppLanguage {
  return resolveLanguage(useUi.getState().language, browserLanguages());
}

/** This tab was opened with `?pseudo`: the Language setting offers the pseudo-language for as long as the tab lives. */
const PSEUDO_TAB_KEY = "galley.pseudo";

// With storage switched off, the flag lasts only as long as the address has it.
function rememberedForTab(): boolean {
  try {
    return sessionStorage.getItem(PSEUDO_TAB_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberForTab(): void {
  try {
    sessionStorage.setItem(PSEUDO_TAB_KEY, "1");
  } catch {
    // See rememberedForTab.
  }
}

/** Whether the Language setting offers the pseudo-language here: in development, or in a tab opened with `?pseudo`. */
export function pseudoOfferedHere(): boolean {
  return pseudoOffered(import.meta.env.DEV, window.location.search, rememberedForTab());
}

let started = false;

/**
 * App calls this as it first renders: the starting language shows, and
 * nothing does until its words are in; an address with `?pseudo` is
 * remembered for the tab before anything moves away from it. Later calls do
 * nothing.
 */
export function startLanguage(): void {
  if (started) return;
  started = true;
  if (new URLSearchParams(window.location.search).has(PSEUDO_FLAG)) rememberForTab();
  void startIn(initialLanguage());
}

// Saves go one after another, and a choice overtaken by a newer one is not
// sent at all: the server ends up holding the last thing the person chose,
// however fast they change it.
let saving: Promise<unknown> = Promise.resolve();
let latest = 0;
/** Choices not yet settled with the server: while any is, what the server last said is older than what shows. */
let unsettled = 0;
/** What the server is known to hold, to put back if a save is refused. Undefined until it has said. */
let confirmed: AppLanguage | null | undefined;

async function save(keeper: ReturnType<typeof languageKeeper>, language: AppLanguage | null): Promise<void> {
  if (keeper === "settings") {
    setQueryData(keys.settings(), await api("PATCH /api/settings", { body: { language } }));
  } else if (keeper === "account") {
    const account = await api("PATCH /api/account", { body: { language } });
    useMeta.setState((state) => (state.meta?.account ? { meta: { ...state.meta, account: { ...state.meta.account, language: account.language ?? null } } } : state));
  }
}

/**
 * The person chose a language (null: whatever their browser asks for). It
 * shows at once and is saved where it lives: the computer's settings in local
 * mode, their account when signed in on a hosted install, otherwise only this
 * browser. Refused, it is put back and a toast says so. Resolves true once it
 * is showing and saved; false when the server refused it or a later choice
 * overtook it (that one says when it is saved).
 */
export function chooseLanguage(next: AppLanguage | null): Promise<boolean> {
  const ui = useUi.getState();
  const before = ui.language;
  ui.setLanguage(next);
  const shown = showLanguage(resolveLanguage(next, browserLanguages()));
  const keeper = languageKeeper(useMeta.getState().meta);
  const ticket = ++latest;
  unsettled++;
  const saved = saving
    .then(async () => {
      if (ticket !== latest) return false;
      try {
        await save(keeper, next);
        confirmed = next;
        return true;
      } catch (caught) {
        // Only undo what is still showing: a later choice has its own save.
        if (ticket === latest && useUi.getState().language === next) {
          const back = confirmed === undefined ? before : confirmed;
          useUi.getState().setLanguage(back);
          await showLanguage(resolveLanguage(back, browserLanguages()));
        }
        notify({
          tone: "danger",
          title: currentIntl().formatMessage({ defaultMessage: "Couldn’t change the language", description: "Toast title when saving the language chosen in the Language setting fails; the app goes back to the language it showed before." }),
          body: errorShape(caught).message,
        });
        return false;
      }
    })
    .finally(() => unsettled--);
  saving = saved;
  return Promise.all([saved, shown]).then(([ok]) => ok);
}

/**
 * The server said which language is saved: at start, when the window comes
 * back into view (local mode), and with each account it reports (a hosted
 * install). It shows, and this browser keeps a copy for the next start. While
 * a choice is on its way to the server, that choice is newer, so this waits.
 */
export function followSavedLanguage(saved: AppLanguage | null): void {
  if (unsettled > 0) return;
  confirmed = saved;
  const ui = useUi.getState();
  if (ui.language !== saved) ui.setLanguage(saved);
  void showLanguage(resolveLanguage(saved, browserLanguages()));
}

/** The server's settings arrived: in local mode they hold the language (a hosted install keeps it on each account instead). */
export function followSettingsLanguage(settings: Settings): void {
  if (useMeta.getState().meta?.mode !== "local") return;
  // A server from before languages sends none: that is no choice.
  followSavedLanguage(settings.language ?? null);
}
