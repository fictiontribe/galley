/**
 * The request's language on a hosted install, where a person's own choice is
 * their account's and the install's default is an owner's: and the e-mails,
 * each in its recipient's language — an invitation in the install's default,
 * else the inviting person's; a new-password link in the account's own,
 * else the install's default, else the asking browser's (a finished language
 * only: the others are previews, used only when chosen). The rules run on
 * stand-in catalogs; a second start checks the shipped ones word for word.
 */
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { MailMessage, MailTransport } from "@galley/core/forms";
import { setCatalogForTests } from "@galley/core/messages";
import english from "../../core/src/locales/en.json" with { type: "json" };
import { call, EDITOR, EDITOR_HOST, sandbox, startHosted } from "./hosted-helpers";

const box = sandbox("request-language");
const PASSWORD = "correct horse battery staple";

afterAll(() => box.cleanup(), 120_000);
afterEach(() => (["ru", "uk", "es", "ja"] as const).forEach((language) => setCatalogForTests(language, null)));

const NOTHING_HERE = "There's nothing at this address.";
const INVITED = "{invitedBy} invited you to edit {host}";
const NEW_PASSWORD = "Choose a new password for {host}";

const idsOf = (message: string): string[] => Object.entries(english).filter(([, entry]) => entry.message === message).map(([id]) => id);
const catalog = (pairs: Record<string, string>) => Object.fromEntries(Object.entries(pairs).flatMap(([message, translation]) => idsOf(message).map((id) => [id, translation])));

function fakeMail(): { sent: MailMessage[]; transport: MailTransport } {
  const sent: MailMessage[] = [];
  return { sent, transport: { from: "editor@example.com", async send(message) { sent.push(message); } } };
}

/** The next e-mail: a forgotten-password link is sent after the answer, in the background. */
async function nextMail(sent: MailMessage[], before: number): Promise<MailMessage> {
  for (const started = Date.now(); sent.length <= before; ) {
    if (Date.now() - started > 15_000) throw new Error("no e-mail arrived");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return sent.at(-1)!;
}

describe("on a hosted install", () => {
  it("answers in the account's own language, else the install's default, else the browser's; e-mails go in the recipient's", async () => {
    setCatalogForTests("ru", catalog({ [NOTHING_HERE]: "Здесь ничего нет.", [INVITED]: "{invitedBy} приглашает вас в {host}", [NEW_PASSWORD]: "Новый пароль для {host}" }));
    setCatalogForTests("uk", catalog({ [NOTHING_HERE]: "Тут нічого немає.", [INVITED]: "{invitedBy} запрошує вас до {host}" }));
    // Translated, but a preview: never taken from a browser.
    setCatalogForTests("es", catalog({ [NOTHING_HERE]: "Aquí no hay nada.", [NEW_PASSWORD]: "Elige una contraseña nueva para {host}" }));
    setCatalogForTests("ja", catalog({ [NEW_PASSWORD]: "{host} の新しいパスワード" }));
    const mail = fakeMail();
    const started = await startHosted(box, box.folder("home"), { GALLEY_PUBLIC_URL: EDITOR, GALLEY_PASSWORD: PASSWORD, GALLEY_OWNER_NAME: "Sam Owner", GALLEY_OWNER_EMAIL: "sam@example.com" }, { mailer: mail.transport });
    const signedIn = await call(started.port, "POST", "/api/auth/login", { body: { email: "sam@example.com", password: PASSWORD } });
    expect(signedIn.status, signedIn.text).toBe(200);
    const owner = signedIn.cookies[0]!;
    const asOwner = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => call(started.port, method, path, { cookie: owner, headers, ...(body === undefined ? {} : { body }) });
    const missing = async (headers: Record<string, string> = {}) => (await asOwner("GET", "/api/no-such-route", undefined, headers)).body.error.message;

    expect(await missing({ "accept-language": "es" })).toBe(NOTHING_HERE);
    expect((await asOwner("PATCH", "/api/settings", { language: "uk" })).status).toBe(200);
    expect(await missing({ "accept-language": "es" })).toBe("Тут нічого немає.");
    expect((await asOwner("PATCH", "/api/account", { language: "ru" })).status).toBe(200);
    expect(await missing({ "accept-language": "es" })).toBe("Здесь ничего нет.");

    // An invitee has no account: the install's default (uk) comes before the inviting owner's own (ru).
    expect((await asOwner("POST", "/api/people/invitations", { email: "kim@example.com", role: "editor" })).status).toBe(200);
    expect(mail.sent.at(-1)!.subject).toBe(`Sam Owner запрошує вас до ${EDITOR_HOST}`);
    // Without a default, the inviting person's language.
    expect((await asOwner("PATCH", "/api/settings", { language: null })).status).toBe(200);
    expect((await asOwner("POST", "/api/people/invitations", { email: "lee@example.com", role: "editor" })).status).toBe(200);
    expect(mail.sent.at(-1)!.subject).toBe(`Sam Owner приглашает вас в ${EDITOR_HOST}`);

    // A new-password link someone asked for: the account's own language, whatever the asking browser says…
    const forgot = (headers: Record<string, string>) => call(started.port, "POST", "/api/auth/forgot", { headers, body: { email: "sam@example.com" } });
    expect((await asOwner("PATCH", "/api/account", { language: "ja" })).status).toBe(200);
    let before = mail.sent.length;
    await forgot({ "accept-language": "es" });
    expect((await nextMail(mail.sent, before)).subject).toBe(`${EDITOR_HOST} の新しいパスワード`);
    // …and with none chosen anywhere, the asking browser's when it is a finished language: Spanish is still a preview, so English.
    expect((await asOwner("PATCH", "/api/account", { language: null })).status).toBe(200);
    before = mail.sent.length;
    await forgot({ "accept-language": "es-MX, en;q=0.5" });
    expect((await nextMail(mail.sent, before)).subject).toBe(`Choose a new password for ${EDITOR_HOST}`);
  }, 60_000);

  it("says the shipped catalogs' sentences: an invitation in Russian, a role refusal in Russian and Japanese", async () => {
    const mail = fakeMail();
    const { port } = await startHosted(box, box.folder("home"), { GALLEY_PUBLIC_URL: EDITOR, GALLEY_PASSWORD: PASSWORD, GALLEY_OWNER_NAME: "Sam Owner", GALLEY_OWNER_EMAIL: "sam@example.com" }, { mailer: mail.transport });
    const owner = (await call(port, "POST", "/api/auth/login", { body: { email: "sam@example.com", password: PASSWORD } })).cookies[0]!;

    expect((await call(port, "PATCH", "/api/account", { cookie: owner, body: { language: "ru" } })).status).toBe(200);
    const invited = await call(port, "POST", "/api/people/invitations", { cookie: owner, body: { email: "kim@example.com", role: "editor" } });
    expect(invited.status, invited.text).toBe(200);
    expect(mail.sent.at(-1)!.subject).toBe(`Sam Owner приглашает вас редактировать ${EDITOR_HOST}`);
    expect(mail.sent.at(-1)!.text.split("\n")[0]).toBe(`Sam Owner приглашает вас в Galley редактировать сайт по адресу ${EDITOR_HOST} в роли редактора.`);

    const accepted = await call(port, "POST", "/api/auth/link", { body: { code: String(invited.body.link.url).split("#")[1], password: PASSWORD, name: "Kim Editor" } });
    expect(accepted.status, accepted.text).toBe(200);
    const editor = accepted.cookies[0]!;
    const refusedIn = async (language: string | null) => {
      expect((await call(port, "PATCH", "/api/account", { cookie: editor, body: { language } })).status).toBe(200);
      const answer = await call(port, "GET", "/api/people", { cookie: editor });

      return [answer.status, answer.body.error.message];
    };

    expect(await refusedIn(null)).toEqual([403, "Your account can't do that. Ask an owner of this editor."]);
    expect(await refusedIn("ru")).toEqual([403, "У вашего аккаунта нет прав на это. Обратитесь к владельцу этого редактора."]);
    expect(await refusedIn("ja")).toEqual([403, "このアカウントではその操作はできません。このエディターのオーナーに依頼してください。"]);
  }, 60_000);
});
