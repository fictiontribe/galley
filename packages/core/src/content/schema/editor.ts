/**
 * The site's fields as the editor is handed them. A site keeps sections'
 * `_key` and `_variants` by declaring them on its section types (an Astro
 * schema drops the keys it doesn't name), but both are Galley's own
 * (sections.ts), not fields a person edits. The model keeps the declaration
 * for validation, the adapters and the edits; only the editor's copy leaves
 * them out, with a declared example's copies of them.
 */
import { isReservedSectionKey, withoutSectionKeys } from "../../sections";
import type { BlockType, Field, SiteModel } from "../../types";

function sectionType(block: BlockType): BlockType {
  return {
    ...block,
    fields: fieldsForEditor(block.fields.filter((field) => !isReservedSectionKey(field.key))),
    ...(block.example ? { example: withoutSectionKeys(block.example) } : {}),
  };
}

function forEditor(field: Field): Field {
  return {
    ...field,
    ...(field.fields ? { fields: fieldsForEditor(field.fields) } : {}),
    ...(field.of ? { of: forEditor(field.of) } : {}),
    ...(field.blocks ? { blocks: field.blocks.map(sectionType) } : {}),
  };
}

export function fieldsForEditor(fields: Field[]): Field[] {
  return fields.map(forEditor);
}

export function modelForEditor(model: SiteModel): SiteModel {
  return { ...model, collections: model.collections.map((collection) => ({ ...collection, fields: fieldsForEditor(collection.fields) })) };
}
