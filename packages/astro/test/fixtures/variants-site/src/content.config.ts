// The fixture's content: pages made of sections, read with the kit's
// personalized(), and one form. A form section names its form with
// reference("forms"), as the starters do; a sign-up section draws one on its
// own. A group holds sections of its own, each of which can have versions too.
import { defineCollection, reference } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { formSchema, personalized } from "./galley/schema.js";

const hero = z.object({
  type: z.literal("hero"),
  heading: z.string(),
  text: z.string().default("The section's own text."),
  cta: z.object({ label: z.string(), href: z.string() }).optional(),
  tone: z.enum(["default", "muted"]).default("default"),
});
const box = z.object({ type: z.literal("box"), heading: z.string() });
// Its component draws nothing for an item the site doesn't have.
const pick = z.object({ type: z.literal("pick"), item: z.string() });
const form = z.object({
  type: z.literal("form"),
  heading: z.string(),
  form: reference("forms").optional(),
  // false: the section names a form and doesn't draw it.
  drawn: z.boolean().default(true),
  unstyled: z.boolean().default(false),
  wait: z.number().default(0),
});
// .prefault, not .default: a default stays a bare id, which names no form.
const newsletter = form.extend({ type: z.literal("newsletter"), form: reference("forms").prefault("contact") });
const signup = z.object({ type: z.literal("signup"), heading: z.string() });
// Renders its form to a string first, after `wait`.
const slotform = z.object({ type: z.literal("slotform"), heading: z.string(), wait: z.number().default(0) });
const inner = z.discriminatedUnion("type", [hero, box, form]);
const group = z.object({ type: z.literal("group"), heading: z.string(), sections: z.array(personalized(inner)).default([]) });
const section = z.discriminatedUnion("type", [hero, box, form, newsletter, signup, slotform, group, pick]);

export const collections = {
  forms: defineCollection({ loader: glob({ pattern: "*.json", base: "./src/content/forms" }), schema: formSchema }),
  pages: defineCollection({
    loader: glob({ pattern: "*.json", base: "./src/content/pages" }),
    // `wrap: "string"` renders the sections inside a component that renders
    // them to a string first (Astro.slots.render).
    schema: z.object({ title: z.string(), wrap: z.enum(["layout", "string"]).default("layout"), sections: z.array(personalized(section)).default([]) }),
  }),
};
