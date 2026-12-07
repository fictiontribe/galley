/**
 * What can be attached to a message: images only, a few at a time, each
 * within a size the server will take. Problems are said plainly, per file.
 */
import { bytes } from "@/lib/format";
import { currentIntl } from "@/lib/intl";

export const MAX_ATTACHMENTS = 6;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/svg+xml"];

export interface CandidateFile {
  name: string;
  type: string;
  size: number;
}

export interface AttachmentCheck<T extends CandidateFile> {
  accepted: T[];
  /** Sentences, one per refused file. */
  problems: string[];
}

export function checkAttachments<T extends CandidateFile>(files: T[], alreadyAttached: number): AttachmentCheck<T> {
  const intl = currentIntl();
  const accepted: T[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const name = file.name || /* i18n: Stands for a file to attach to a chat message that has no name, in “{name}” of the messages below. */ intl.formatMessage({ id: "sriep97s", defaultMessage: "That file" });
    if (!ACCEPTED_TYPES.includes(file.type)) {
      // i18n: Chat, a file someone tried to attach is refused. {name} is its file name. PNG, JPG… are file formats.
      problems.push(intl.formatMessage({ id: "q790jxxs", defaultMessage: "“{name}” isn’t an image. Attach PNG, JPG, WebP, GIF, AVIF or SVG files." }, { name }));
      continue;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      problems.push(
        intl.formatMessage(
          // i18n: Chat, a file someone tried to attach is refused. {name} is its file name; {size} and {limit} are sizes such as “12.4 MB”.
          { id: "gqgwo3v0", defaultMessage: "“{name}” is {size}, larger than {limit}. Make it smaller and attach it again." },
          { name, size: bytes(file.size), limit: bytes(MAX_ATTACHMENT_BYTES) },
        ),
      );
      continue;
    }
    if (alreadyAttached + accepted.length >= MAX_ATTACHMENTS) {
      problems.push(
        intl.formatMessage(
          // i18n: Chat, a file someone tried to attach is refused. {count} is how many images one message takes; {name} is the file's name.
          { id: "l4oonrbp", defaultMessage: "Only {count, plural, one {# image fits} other {# images fit}} in one message, so “{name}” wasn’t added." },
          { count: MAX_ATTACHMENTS, name },
        ),
      );
      continue;
    }
    accepted.push(file);
  }
  return { accepted, problems };
}
