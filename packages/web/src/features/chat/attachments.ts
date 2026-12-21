import { DEFAULT_FILE_MB, DOCUMENT_TYPES, IMAGE_TYPES, MAX_FILES, MB, TOTAL_MB } from "@galley/core/ai/attachment-limits";
import { bytes } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
export const MAX_ATTACHMENTS = MAX_FILES;
export const ACCEPTED_TYPES = [...IMAGE_TYPES, ...Object.keys(DOCUMENT_TYPES).map((key) => "." + key)];

interface CandidateFile { name: string; type: string; size: number }

export function mimeFor(file: CandidateFile) {
  const ext = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "";
  if (Object.hasOwn(DOCUMENT_TYPES, ext)) return DOCUMENT_TYPES[ext as keyof typeof DOCUMENT_TYPES];
  return IMAGE_TYPES.includes(file.type) ? file.type : "";
}

export function checkAttachments<T extends CandidateFile>(files: T[], alreadyAttached: number, limit = DEFAULT_FILE_MB, total = 0) {
  const intl = currentIntl();
  const accepted: T[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const name = file.name;
    if (!mimeFor(file) || !file.size) {
      // i18n: A chat attachment has an unsupported format or no contents.
      problems.push(intl.formatMessage({ id: "h30ildxe", defaultMessage: "Check “{name}”. Attach a nonempty image, PDF, DOCX, PPTX, TXT, MD or CSV file." }, { name }));
    } else if (file.size > limit * MB) {
      problems.push(intl.formatMessage(
        // i18n: Chat, a file someone tried to attach is refused. {name} is its file name; {size} and {limit} are sizes such as “12.4 MB”.
        { id: "gqgwo3v0", defaultMessage: "“{name}” is {size}, larger than {limit}. Make it smaller and attach it again." },
        { name, size: bytes(file.size), limit: bytes(limit * MB) },
      ));
    } else if (alreadyAttached + accepted.length >= MAX_FILES || total + file.size > TOTAL_MB * MB) {
      // i18n: File count and total size for an assistant message.
      problems.push(intl.formatMessage({ id: "wpfbipo7", defaultMessage: "“{name}” wasn’t added. Attach up to six files totaling 25 MB." }, { name }));
    } else {
      total += file.size;
      accepted.push(file);
    }
  }
  return { accepted, problems };
}
