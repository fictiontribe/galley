// The listing for each starter on portal.astro.build, in the order the kit pastes it:
// title, summary, description, categories, technology, price, repository, demo.
// Every claim was checked against the starter on main; check-copy.mjs checks the catalog's and the kit's rules,
// and write-listings.mjs turns this into the listing.md that goes with each theme's images.

export const COPY = {
  lowfield: {
    starter: "starters/astro-starter",
    demo: "https://lowfield.galleycms.com/",
    repository: "https://github.com/fictiontribe/galley/tree/main/starters/astro-starter",
    categories: ["Landing Page", "Blog"],
    technology: ["TypeScript"],
    price: "Free",
    listed: "https://astro.build/themes/details/lowfield-studio/",
    title: "Lowfield: Studio & Small Business Astro Template for Galley",
    summary:
      "A site for a small studio or local business, made for Galley. Your client edits it in a form or on the page and checks each change before it goes live.",
    description: [
      "Lowfield is a complete site for a small studio, practice or local business, shown with sample content for a made-up architecture studio. It has home, services, about, pricing, contact and journal pages, built from 17 section types: hero, gallery, features, steps, stats, testimonials, pricing, FAQ, team, latest posts, a contact form and more. The journal has authors, reading times and a page for every tag. Three looks are included, one of them dark.",
      "Lowfield comes ready for Galley, the open-source CMS built for Astro. Open the site in Galley and every page is ready to edit. Each section has a form, your client can retype words on the page itself, and they can drag sections into a new order or add new ones from a library with a picture of each. With an Anthropic API key, they can also ask for a change in plain words.",
      "Every change waits in Proof, marked up beside the live site, until someone presses Publish. Publishing is a commit to your own repository, or a pull request if you want to review it first.",
      "For you, there is no CMS to configure and no database. The content stays in Markdown and JSON files in your repository, and every section type has a schema, so a content mistake fails the build with a clear message. For your client, a new sentence or photo no longer waits on you, and Galley's content mode changes only content and images, never the code.",
      "Built with Astro 7 and TypeScript, with no UI framework, no CSS framework and no tracking. Fonts are self-hosted, the contact form works without JavaScript, and configuration for Netlify and Cloudflare is included. Galley is optional. Lowfield is an ordinary Astro project and works without it. MIT licence. The studio, its people and its clients are made up.",
    ],
  },
  ferrow: {
    starter: "starters/astro-saas",
    demo: "https://ferrow.galleycms.com/",
    repository: "https://github.com/fictiontribe/galley/tree/main/starters/astro-saas",
    categories: ["Landing Page", "Blog"],
    technology: ["TypeScript"],
    price: "Free",
    listed: "https://astro.build/themes/details/ferrow/",
    title: "Ferrow: B2B SaaS Astro Template for Galley",
    summary:
      "A marketing site for a B2B software company, made for Galley. Marketing edits pages, pricing and the changelog in a form or on the page, and checks each change before it goes live.",
    description: [
      "Ferrow is a complete marketing site for a B2B software company, shown with sample content for a made-up maintenance and compliance platform. It has home, product, pricing, solutions, customer stories, blog, changelog, security, about and contact pages, built from 29 section types: heroes, logo walls, feature tabs, metrics, pricing tiers, comparison tables, integrations, testimonials, FAQ, a newsletter sign-up, forms and more. The product screenshots, logos and portraits are SVG drawn in the site's colours, so they change with each of its three looks, one of them dark.",
      "Ferrow comes ready for Galley, the open-source CMS built for Astro. Every page section opens as a form, marketing can retype words on the page itself, and they can drag sections into a new order or add new ones from a library with a picture of each. Customer stories, blog posts and changelog entries each have their own list. With an Anthropic API key, they can also ask for a change in plain words.",
      "Every change waits in Proof, marked up beside the live site, until someone presses Publish. Publishing is a commit to your own repository, or a pull request if you want to review it first.",
      "For you, there is no CMS to configure and no database. The content stays in Markdown and JSON files in your repository, and every section type has a schema, so a content mistake fails the build with a clear message. For marketing, a new landing page or a pricing change no longer waits on a developer, and Galley's content mode changes only content and images, never the code.",
      "Built with Astro 7 and TypeScript, with no UI framework, no CSS framework and no tracking. Fonts are self-hosted, menus and tabs work from the keyboard and without JavaScript, and configuration for Netlify and Cloudflare is included. Galley is optional. Ferrow is an ordinary Astro project and works without it. MIT licence. The company, its customers and its figures are made up.",
    ],
  },
  caddow: {
    starter: "starters/astro-editorial",
    demo: "https://caddow.galleycms.com/",
    repository: "https://github.com/fictiontribe/galley/tree/main/starters/astro-editorial",
    categories: ["Portfolio", "Blog"],
    technology: ["TypeScript"],
    price: "Free",
    title: "Caddow: Fashion & Editorial Astro Template for Galley",
    summary:
      "A photography-led site for a small fashion label, made for Galley. Your client changes campaigns, lookbooks and journal posts in a form or on the page, and checks each change before it goes live.",
    description: [
      "Caddow is a photography-led site for a small fashion label, shown with sample content for a made-up coat and knitwear brand. It has a full-screen campaign, lookbooks, a journal with tags, stockists and an atelier page, built from 20 image-first section types. Three looks are included, one of them dark.",
      "Caddow comes ready for Galley, the open-source CMS built for Astro. Your client can retype words on the page, click a picture to replace it from the media library, change a lookbook in a form, and drag sections into a new order or add new ones from a library with a picture of each. With an Anthropic API key, they can also ask for a change in plain words.",
      "Every change waits in Proof, marked up beside the live site, until someone presses Publish. Publishing is a commit to your own repository, or a pull request if you want to review it first.",
      "For you, there is no CMS to configure and no database. The content stays in Markdown and JSON files in your repository, and every section type has a schema, so a content mistake fails the build with a clear message. For your client, a new season no longer waits on you, and Galley's content mode changes only content and images, never the code.",
      "Built with Astro 7 and TypeScript, with no UI framework, no CSS framework and no tracking. Fonts are self-hosted, and configuration for Netlify and Cloudflare is included. Galley is optional. Caddow is an ordinary Astro project and works without it. MIT licence. The label, its people and its shops are made up, and the photographs are AI-generated.",
    ],
  },
  sarking: {
    starter: "starters/astro-blog",
    demo: "https://sarking.galleycms.com/",
    repository: "https://github.com/fictiontribe/galley/tree/main/starters/astro-blog",
    categories: ["Blog"],
    technology: ["TypeScript"],
    price: "Free",
    title: "Sarking: Long-Form Blog Astro Template for Galley",
    summary:
      "A long-form blog made for Galley, with charts, comparison tables and timelines in plain Markdown. Writers edit posts in a form or on the page and check each change before it goes live.",
    description: [
      "Sarking is a blog for people who write with evidence, shown with sample content for a made-up notebook about cutting a 1930s house's energy use. Posts are plain Markdown, with charts, comparison tables, verdicts, timelines and callouts written as fenced blocks and drawn on the server, so they read without JavaScript. It has authors, series, topics, an archive, search, RSS and JSON feeds, and a Markdown copy of every page with llms.txt for AI agents. Three looks are included, each light and dark.",
      "Sarking comes ready for Galley, the open-source CMS built for Astro. Writers can edit a post in a form or retype its words on the page, and arrange its pages from 18 section types, each with a picture in the library. With an Anthropic API key, they can also ask for a change in plain words.",
      "Every change waits in Proof, marked up beside the live site, until someone presses Publish. Publishing is a commit to your own repository, or a pull request if you want to review it first.",
      "For you, there is no CMS to configure and no database. Posts stay in Markdown files in your repository, and every section type has a schema, so a content mistake fails the build with a clear message. For writers, a correction no longer waits on you, and Galley's content mode changes only content and images, never the code.",
      "Built with Astro 7 and TypeScript, with no UI framework, no CSS framework and no tracking. Fonts are self-hosted, and configuration for Netlify and Cloudflare is included. Galley is optional. Sarking is an ordinary Astro project and works without it. MIT licence. The writer and the house are made up.",
    ],
  },
};
