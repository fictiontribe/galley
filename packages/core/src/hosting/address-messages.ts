/**
 * The server's sentences for the address and name codes of addresses.ts. The
 * web checks the same before it asks and says them in its own messages
 * (features/hosting/logic.ts), so only a caller that skipped those checks
 * reads these.
 */
import { say, type Said } from "../messages/said";
import type { AddressesProblem, AddressField, AddressProblem, EditorNameProblem } from "./addresses";
import { MAX_EDITOR_NAME } from "./addresses";

/** What is wrong with one of the three addresses, the field named in each sentence. */
export function addressProblemSaid(problem: AddressProblem, field: AddressField): Said {
  switch (problem.code) {
    case "missing":
      // i18n: The address the hosted editor, its preview or its live comparison (its third address, for comparing changes with the live site) would have, when it is empty.
      return say({ id: "vmzdttto", defaultMessage: "{field, select, preview {The preview's address is missing. Type a name like cms.example.com.} live {The live comparison's address is missing. Type a name like cms.example.com.} other {The editor's address is missing. Type a name like cms.example.com.}}" }, { field });
    case "scheme":
      // i18n: An address typed with a scheme. {scheme} is what was typed before “//” (“https:”). The live comparison is the hosted editor's third address.
      return say({ id: "gp6tmlqw", defaultMessage: "{field, select, preview {The preview's address should be just the name, without “{scheme}//” — like cms.example.com.} live {The live comparison's address should be just the name, without “{scheme}//” — like cms.example.com.} other {The editor's address should be just the name, without “{scheme}//” — like cms.example.com.}}" }, { field, scheme: problem.scheme });
    case "wildcard":
      // i18n: An address typed with “*”. The live comparison is the hosted editor's third address.
      return say({ id: "m3805sv8", defaultMessage: "{field, select, preview {The preview's address can't be a wildcard. Type one name, like cms.example.com.} live {The live comparison's address can't be a wildcard. Type one name, like cms.example.com.} other {The editor's address can't be a wildcard. Type one name, like cms.example.com.}}" }, { field });
    case "path":
      // i18n: An address typed with a path after the name. The live comparison is the hosted editor's third address.
      return say({ id: "agx9nj28", defaultMessage: "{field, select, preview {The preview's address should be just the name, without a path — like cms.example.com.} live {The live comparison's address should be just the name, without a path — like cms.example.com.} other {The editor's address should be just the name, without a path — like cms.example.com.}}" }, { field });
    case "ip":
      // i18n: An address typed as an IP address. The live comparison is the hosted editor's third address.
      return say({ id: "odsu1oy6", defaultMessage: "{field, select, preview {The preview's address should be a name, not an IP address: HTTPS needs a name, like cms.example.com.} live {The live comparison's address should be a name, not an IP address: HTTPS needs a name, like cms.example.com.} other {The editor's address should be a name, not an IP address: HTTPS needs a name, like cms.example.com.}}" }, { field });
    case "port":
      // i18n: An address typed with a port (“:8443”). The live comparison is the hosted editor's third address.
      return say({ id: "im0wsjme", defaultMessage: "{field, select, preview {The preview's address should be just the name, without a port — like cms.example.com.} live {The live comparison's address should be just the name, without a port — like cms.example.com.} other {The editor's address should be just the name, without a port — like cms.example.com.}}" }, { field });
    case "too-long":
      // i18n: An address longer than a domain name may be. The live comparison is the hosted editor's third address.
      return say({ id: "dyur01j1", defaultMessage: "{field, select, preview {The preview's address is too long for a domain name.} live {The live comparison's address is too long for a domain name.} other {The editor's address is too long for a domain name.}}" }, { field });
    case "characters":
      // i18n: An address with characters a domain name can't have. The live comparison is the hosted editor's third address.
      return say({ id: "yxf9sotp", defaultMessage: "{field, select, preview {The preview's address can only use letters, digits, dashes and dots, like cms.example.com.} live {The live comparison's address can only use letters, digits, dashes and dots, like cms.example.com.} other {The editor's address can only use letters, digits, dashes and dots, like cms.example.com.}}" }, { field });
    case "no-domain":
      // i18n: An address of one word, with no domain (“intranet”). The live comparison is the hosted editor's third address.
      return say({ id: "sdtlw714", defaultMessage: "{field, select, preview {The preview's address needs a domain, like cms.example.com.} live {The live comparison's address needs a domain, like cms.example.com.} other {The editor's address needs a domain, like cms.example.com.}}" }, { field });
  }
}

/** What stops the three addresses, as the server says it. */
export function addressesProblemSaid(problem: AddressesProblem): Said {
  if (problem.code === "address") return addressProblemSaid(problem.problem, problem.field);
  // i18n: When no preview and live comparison addresses can be made from the hosted editor's address. {editor} is that address (cms.example.com). The live comparison is the hosted editor's third address.
  if (problem.code === "underivable") return say({ id: "xirulthx", defaultMessage: "The preview and the live comparison need addresses of their own, and none can be made from {editor}. Type them too, like cms-preview.example.com and cms-live.example.com." }, { editor: problem.editor });
  // i18n: When two of the hosted editor's three addresses are the same. The live comparison is its third address.
  return say({ id: "u9qf7s9q", defaultMessage: "The editor, the preview and the live comparison each need an address of their own." });
}

/** What is wrong with the short name everything created on the host carries. */
export function editorNameSaid(problem: EditorNameProblem): Said {
  // i18n: The short name everything created on the host carries is empty. Keep “acme-editor” as it is.
  if (problem === "missing") return say({ id: "onczdenk", defaultMessage: "Give the editor a short name, like “acme-editor”." });
  // i18n: The short name everything created on the host carries is too long. {limit} is a number of characters.
  if (problem === "too-long") return say({ id: "rkakftnf", defaultMessage: "Keep the name to {limit, plural, one {# character} other {# characters}} or fewer." }, { limit: MAX_EDITOR_NAME });
  // i18n: The short name everything created on the host carries has characters it can't have. Keep “acme-editor” as it is.
  return say({ id: "sign7618", defaultMessage: "Use lowercase letters, digits and single dashes, starting with a letter and ending with a letter or digit — like “acme-editor”." });
}
