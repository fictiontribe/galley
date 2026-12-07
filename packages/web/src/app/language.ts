/**
 * Choosing the language of the app's own screens and keeping it in step, for
 * the Language settings: the person's own (App settings in local mode, Your
 * account on a hosted install) and a hosted install's default (App settings,
 * for owners). The decisions are lib/language.ts and the words lib/intl.ts;
 * this is where they meet the store, the server and the browser. Mirrors
 * app/theme.ts.
 */
import type { Settings } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { currentIntl, showLanguage, startIn } from "@/lib/intl";
import { LANGUAGE_NAMES, PSEUDO_FLAG, languageKeeper, pseudoOffered, resolveLanguage, type AppLanguage, type SavedLanguage } from "@/lib/language";
import { setQueryData } from "@/lib/query";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { keys } from "@/lib/sync";

function browserLanguages(): readonly string[] {
  return typeof navigator === "undefined" ? [] : navigator.languages;
}

/** What this browser last knew was saved. */
function savedHere(): SavedLanguage {
  const { language, installLanguage } = useUi.getState();
  return { own: language, installDefault: installLanguage };
}

/** What the app opens in, from what this browser last knew was saved (lib/language.ts `resolveLanguage`). */
export function initialLanguage(): AppLanguage {
  return resolveLanguage(savedHere(), browserLanguages());
}

/** Languages whose words didn't arrive and the person has been told: once each, until they do or the person chooses again. */
const toldNotLoaded = new Set<AppLanguage>();
let retryArmed = false;

/**
 * After `language` was shown, or should have been: if its words didn't
 * arrive, a toast says so (once, until they do) and the next time the window
 * gets focus tries again.
 */
function afterShowing(language: AppLanguage, loaded: boolean): void {
  if (loaded) {
    toldNotLoaded.delete(language);
    return;
  }
  // A later choice took over; it says how it went.
  if (language !== initialLanguage()) return;
  if (!retryArmed) {
    retryArmed = true;
    window.addEventListener(
      "focus",
      () => {
        retryArmed = false;
        void showSaved();
      },
      { once: true },
    );
  }
  if (toldNotLoaded.has(language)) return;
  toldNotLoaded.add(language);
  // i18n-ignore: English on purpose, as the language that didn't load is the one a translation would be in.
  notify({ tone: "warning", title: `Couldn’t load ${LANGUAGE_NAMES[language]}`, body: "Showing English for now; it will try again. If it keeps failing, reload the page." });
}

function showSaved(): Promise<void> {
  const language = initialLanguage();
  return showLanguage(language).then((loaded) => afterShowing(language, loaded));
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
  const language = initialLanguage();
  void startIn(language).then((loaded) => afterShowing(language, loaded));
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
 * The person chose a language (null: none, so a hosted install's default or
 * else their browser decides). It shows at once and is saved where it lives:
 * the computer's settings in local mode, their account when signed in on a
 * hosted install, otherwise only this browser. Refused, it is put back and a
 * toast says so. Resolves true once it is showing and saved; false when the
 * server refused it or a later choice overtook it (that one says when it is
 * saved).
 */
export function chooseLanguage(next: AppLanguage | null): Promise<boolean> {
  // Choosing is trying again: if the words still don't arrive, the toast says so again.
  toldNotLoaded.clear();
  const ui = useUi.getState();
  const before = ui.language;
  ui.setLanguage(next);
  const shown = showSaved();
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
          await showSaved();
        }
        notify({
          tone: "danger",
          /* i18n: Toast title when saving the language chosen in the Language setting fails; the
             app goes back to the language it showed before. */
          title: currentIntl().formatMessage({ id: "ter4l0m2", defaultMessage: "Couldn’t change the language" }),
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
 * The server said which language the person chose: from the settings at
 * start and when the window comes back into view (local mode), and with each
 * account it reports (a hosted install). It shows, and this browser keeps a
 * copy for the next start. While a choice is on its way to the server, that
 * choice is newer, so this waits.
 */
export function followOwnLanguage(own: AppLanguage | null): void {
  if (unsettled > 0) return;
  confirmed = own;
  const ui = useUi.getState();
  if (ui.language !== own) ui.setLanguage(own);
  void showSaved();
}

/** The server said what a hosted install's default is: it shows for anyone who hasn't chosen their own, and this browser keeps a copy. */
export function followInstallLanguage(installDefault: AppLanguage | null): void {
  const ui = useUi.getState();
  if (ui.installLanguage !== installDefault) ui.setInstallLanguage(installDefault);
  void showSaved();
}

/** The server's settings arrived: in local mode their language is the person's own; on a hosted install it is the install's default. */
export function followSettingsLanguage(settings: Settings): void {
  // A server from before languages sends none: that is no choice.
  const language = settings.language ?? null;
  if (useMeta.getState().meta?.mode === "local") followOwnLanguage(language);
  else followInstallLanguage(language);
}

/**
 * An owner chose a hosted install's default language (null: each person's
 * browser decides). Saved to the server's settings; it shows for everyone who
 * hasn't chosen their own, this browser included. Rejects when refused, with
 * the settings unchanged.
 */
export async function chooseInstallLanguage(next: AppLanguage | null): Promise<void> {
  const settings = await api("PATCH /api/settings", { body: { language: next } });
  setQueryData(keys.settings(), settings);
  followInstallLanguage(settings.language ?? null);
}
