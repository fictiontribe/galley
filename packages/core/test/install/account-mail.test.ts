/** The account e-mails, in the language they are given: English unchanged, a translation used, the date said in that language, HTML still escaped. */
import { afterEach, describe, expect, it } from "vitest";
import english from "../../src/locales/en.json" with { type: "json" };
import { invitationEmail, passwordLinkEmail } from "../../src/install/account-mail";
import { setCatalogForTests } from "../../src/messages/language";

const idOf = (message: string): string => {
  const found = Object.entries(english).find(([, entry]) => entry.message === message);
  if (!found) throw new Error(`no message ${message}`);
  return found[0];
};

const invitation = { to: "new@example.com", product: "Galley", address: "https://cms.example.com", invitedBy: "Sam <b>Owner</b>", url: "https://cms.example.com/join#x", expiresAt: "2026-11-25T14:05:00Z" };

afterEach(() => setCatalogForTests("ru", null));

describe("account e-mails", () => {
  it("say the role with its article and the expiry in UTC, in English as before", () => {
    const mail = invitationEmail({ ...invitation, role: "editor" }, "en");

    expect(mail.subject).toBe("Sam <b>Owner</b> invited you to edit cms.example.com");
    expect(mail.text.split("\n")[0]).toBe("Sam <b>Owner</b> invited you to edit the site at cms.example.com with Galley, as an Editor.");
    expect(invitationEmail({ ...invitation, role: "contributor" }, "en").text).toContain("as a Contributor.");
    expect(mail.text).toContain("It works once, until 25 Nov 2026, 14:05 UTC.");
    expect(mail.html).toContain("Sam &lt;b&gt;Owner&lt;/b&gt;");
  });

  it("are written in the recipient's language, the date included", () => {
    setCatalogForTests("ru", {
      [idOf("Choose a new password for {host}")]: "Новый пароль для {host}",
      [idOf("It works once, until {expires}. Your current password keeps working until the link is used.")]: "Ссылка действует один раз, до {expires}.",
    });
    const mail = passwordLinkEmail({ to: "a@example.com", product: "Galley", address: "https://cms.example.com", url: "https://cms.example.com/new-password#x", expiresAt: "2026-11-25T14:05:00Z" }, "ru");

    expect(mail.subject).toBe("Новый пароль для cms.example.com");
    expect(mail.text).toMatch(/Ссылка действует один раз, до 25 нояб\. 2026 г\., 14:05 UTC\./);
    expect(mail.text).toContain("Someone asked for a link to choose a new password for Galley at cms.example.com.");
  });

  it("read from the pseudo-language's real catalog", () => {
    expect(invitationEmail({ ...invitation, role: "owner" }, "en-XA").subject).toMatch(/^\[Sam <b>Owner<\/b> .*ḗḗḓīŧ cms\.example\.com\]$/);
  });
});
