import type { z } from "astro/zod";
import type { FormDefinition, ScriptsConfig, SectionVariant } from "../src/kit";

/** A form file: src/content/forms/<id>.json. */
export declare const formSchema: z.ZodType<FormDefinition>;
/** The scripts setup: src/data/scripts.json. */
export declare const scriptsSchema: z.ZodType<ScriptsConfig>;
export declare const FIELD_TYPES: readonly FormDefinition["fields"][number]["type"][];
/** A zod error as plain lines: “scripts[0].settings.containerId: …”. */
export declare function describeIssues(error: z.ZodError): string[];

/** One other version of a section, for an audience a host names. */
export declare const sectionVariantSchema: z.ZodType<SectionVariant>;
/** A section's key and its other versions, to spread into a section's object schema. */
export declare const personalizable: {
  _key: z.ZodOptional<z.ZodString>;
  _variants: z.ZodOptional<z.ZodArray<typeof sectionVariantSchema>>;
};
/** A version as `personalized` parses it: unless it is hidden, `props` is the section with the version's fields laid over, parsed. */
export type ParsedVariant<T> = SectionVariant & { props?: T };
/** A blocks list's item schema that also reads the item's `_key` and other versions: `z.array(personalized(section))`. */
export declare function personalized<T extends z.ZodType>(item: T, discriminator?: string): z.ZodType<z.output<T> & { _key?: string; _variants?: ParsedVariant<z.output<T>>[] }, unknown>;
