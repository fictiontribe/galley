/**
 * The built-in catalogue's words (kit-catalog.ts) as messages, by entry id
 * and setting key, for the answers the server makes (the catalogue route):
 * said in the request's language. kit-catalog.ts keeps them in English, as
 * data the web, its dev mock and the site runtime read; the web says the same
 * words from its own messages (web features/plugins/kitWords.ts), because the
 * browser never carries the server's catalog. test/kit-words.test.ts holds
 * the English here to kit-catalog's. A plugin's entries keep their own words.
 */
import { PRODUCT } from "./brand";
import type { FormProviderInfo, ScriptIntegrationInfo } from "./kit";
import { say, type Said } from "./messages/said";

interface EntryWords {
  name?: Said;
  description: Said;
  settings: Record<string, { label: Said; help?: Said; placeholder?: Said }>;
}

const FORM_WORDS: Record<string, EntryWords> = {
  galley: {
    // i18n: Forms › Where it goes, the destination Galley inbox: its name. {product} is the editor's name (Galley).
    name: say({ id: "syi8dlzm", defaultMessage: "{product} inbox" }, { product: PRODUCT.name }),
    // i18n: Forms › Where it goes, the destination Galley inbox: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "lxdn30vc", defaultMessage: "Submissions arrive in this app's inbox, with e-mail alerts and forwarding. The default." }),
    settings: {
      endpoint: {
        // i18n: Forms › Where it goes, the destination Galley inbox: the label of one of its settings. Short.
        label: say({ id: "mjr9h9l6", defaultMessage: "Capture address" }),
        // i18n: Forms › Where it goes, the destination Galley inbox: the hint under its “Capture address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "jgwz4x3r", defaultMessage: "Leave empty to use the address set once for the whole site." }),
      },
    },
  },
  hubspot: {
    // i18n: Forms › Where it goes, the destination HubSpot: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "yhz0fzma", defaultMessage: "Sends to a HubSpot form, so its workflows, lists and notifications run as usual." }),
    settings: {
      portalId: {
        // i18n: Forms › Where it goes, the destination HubSpot: the label of one of its settings. Short.
        label: say({ id: "l9zafwg7", defaultMessage: "Hub ID" }),
      },
      formId: {
        // i18n: Forms › Where it goes, the destination HubSpot: the label of one of its settings. Short.
        label: say({ id: "fjo33bk7", defaultMessage: "Form ID" }),
      },
      region: {
        // i18n: Forms › Where it goes, the destination HubSpot: the label of one of its settings. Short.
        label: say({ id: "ke2sk109", defaultMessage: "Data region" }),
        // i18n: Forms › Where it goes, the destination HubSpot: the hint under its “Data region” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "loeim6jx", defaultMessage: "Only for accounts outside North America, e.g. eu1." }),
      },
    },
  },
  marketo: {
    // i18n: Forms › Where it goes, the destination Marketo: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "ovvmp61j", defaultMessage: "Submits through a Marketo form, keeping its validation, known-visitor matching and campaigns." }),
    settings: {
      munchkinId: {
        // i18n: Forms › Where it goes, the destination Marketo: the label of one of its settings. Short.
        label: say({ id: "axmq6pv8", defaultMessage: "Munchkin ID" }),
      },
      formId: {
        // i18n: Forms › Where it goes, the destination Marketo: the label of one of its settings. Short.
        label: say({ id: "pnkcvfz6", defaultMessage: "Form ID" }),
      },
      host: {
        // i18n: Forms › Where it goes, the destination Marketo: the label of one of its settings. Short.
        label: say({ id: "sqjyj39g", defaultMessage: "Marketo address" }),
        // i18n: Forms › Where it goes, the destination Marketo: the hint under its “Marketo address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "ek4746wt", defaultMessage: "Where your Marketo forms are served from (a landing-page domain or app-xx.marketo.com)." }),
      },
    },
  },
  salesforce: {
    // i18n: Forms › Where it goes, the destination Salesforce: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "t7sfeibs", defaultMessage: "Creates a lead with Web-to-Lead." }),
    settings: {
      orgId: {
        // i18n: Forms › Where it goes, the destination Salesforce: the label of one of its settings. Short.
        label: say({ id: "pv2ncfsr", defaultMessage: "Organization ID" }),
      },
      returnUrl: {
        // i18n: Forms › Where it goes, the destination Salesforce: the label of one of its settings. Short.
        label: say({ id: "tx68g9sh", defaultMessage: "Return address" }),
        // i18n: Forms › Where it goes, the destination Salesforce: the hint under its “Return address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "kdizw8sk", defaultMessage: "Optional. Salesforce sends the visitor here after it accepts the lead." }),
      },
      mode: {
        // i18n: Forms › Where it goes, the destination Salesforce: the label of one of its settings. Short.
        label: say({ id: "obpuwwl2", defaultMessage: "Sending" }),
        // i18n: Forms › Where it goes, the destination Salesforce: the hint under its “Sending” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "q7g3i3ba", defaultMessage: "frame (default): sent in the background and the visitor stays on the page. navigate: the visitor goes to Salesforce and then to the return address." }),
      },
    },
  },
  pardot: {
    // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "zq1tnpm9", defaultMessage: "Posts to an Account Engagement form handler." }),
    settings: {
      handlerUrl: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: say({ id: "pigq88aq", defaultMessage: "Form handler address" }),
      },
      successLocation: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: say({ id: "gf6ipnes", defaultMessage: "Success location" }),
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the hint under its “Success location” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "t83d3ufi", defaultMessage: "Optional. The same address as the handler's Success Location. A page on this site lets the form tell success from failure." }),
      },
      errorLocation: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: say({ id: "waksluwh", defaultMessage: "Error location" }),
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the hint under its “Error location” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "ky0k6ipr", defaultMessage: "Optional. The same address as the handler's Error Location, on this site." }),
      },
      mode: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: say({ id: "p19ec80s", defaultMessage: "Sending" }),
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the hint under its “Sending” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "tbuuhjlp", defaultMessage: "frame (default) or navigate, as for Salesforce." }),
      },
    },
  },
  webhook: {
    // i18n: Forms › Where it goes, the destination Webhook: its name, in the list to pick from and on its card. Short.
    name: say({ id: "use5uys9", defaultMessage: "Webhook" }),
    // i18n: Forms › Where it goes, the destination Webhook: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "lkbwqr1d", defaultMessage: "Posts the submission to any address — an automation tool, a function, your own service." }),
    settings: {
      url: {
        // i18n: Forms › Where it goes, the destination Webhook: the label of one of its settings. Short.
        label: say({ id: "vi8uvpju", defaultMessage: "Address" }),
      },
      format: {
        // i18n: Forms › Where it goes, the destination Webhook: the label of one of its settings. Short.
        label: say({ id: "oplcihfy", defaultMessage: "Format" }),
        // i18n: Forms › Where it goes, the destination Webhook: the hint under its “Format” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "zn8fchx0", defaultMessage: "json (default) or form." }),
      },
    },
  },
  mailto: {
    // i18n: Forms › Where it goes, the destination E-mail program: its name, in the list to pick from and on its card. Short.
    name: say({ id: "rigd469s", defaultMessage: "E-mail program" }),
    // i18n: Forms › Where it goes, the destination E-mail program: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "l958qo73", defaultMessage: "Opens the visitor's own mail program with the answers filled in. A last resort: nothing is stored." }),
    settings: {
      to: {
        // i18n: Forms › Where it goes, the destination E-mail program: the label of one of its settings. Short.
        label: say({ id: "kcf7j6ha", defaultMessage: "Send to" }),
      },
      subject: {
        // i18n: Forms › Where it goes, the destination E-mail program: the label of one of its settings. Short.
        label: say({ id: "noi8gvia", defaultMessage: "Subject" }),
        // i18n: Forms › Where it goes, the destination E-mail program: an example in its empty “Subject” box: the subject of an e-mail a visitor sends.
        placeholder: say({ id: "ry5of2lw", defaultMessage: "Website enquiry" }),
      },
    },
  },
};

const SCRIPT_WORDS: Record<string, EntryWords> = {
  gtm: {
    // i18n: Scripts › Add a script, the script Google Tag Manager: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "b1br4h7t", defaultMessage: "One container that loads your other tags." }),
    settings: {
      containerId: {
        // i18n: Scripts › Add a script, the script Google Tag Manager: the label of one of its settings. Short.
        label: say({ id: "ugs6hzax", defaultMessage: "Container ID" }),
      },
      noscript: {
        // i18n: Scripts › Add a script, the script Google Tag Manager: the label of one of its settings. Short.
        label: say({ id: "dmgcgsc6", defaultMessage: "No-JavaScript frame" }),
        // i18n: Scripts › Add a script, the script Google Tag Manager: the hint under its “No-JavaScript frame” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "xrnepel3", defaultMessage: "Also add Google's older '<'noscript> frame after '<'body>. Only on pages where the container needs no consent." }),
      },
    },
  },
  ga4: {
    // i18n: Scripts › Add a script, the script Google Analytics 4: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "vzqe1dbe", defaultMessage: "Page views and events in Google Analytics." }),
    settings: {
      measurementId: {
        // i18n: Scripts › Add a script, the script Google Analytics 4: the label of one of its settings. Short.
        label: say({ id: "mhq1yi0y", defaultMessage: "Measurement ID" }),
      },
    },
  },
  "meta-pixel": {
    // i18n: Scripts › Add a script, the script Meta Pixel: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "epvsn01l", defaultMessage: "Conversion tracking for Facebook and Instagram ads." }),
    settings: {
      pixelId: {
        // i18n: Scripts › Add a script, the script Meta Pixel: the label of one of its settings. Short.
        label: say({ id: "bld5zubo", defaultMessage: "Pixel ID" }),
      },
    },
  },
  "linkedin-insight": {
    // i18n: Scripts › Add a script, the script LinkedIn Insight Tag: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "e282rilt", defaultMessage: "Conversion tracking and audiences for LinkedIn ads." }),
    settings: {
      partnerId: {
        // i18n: Scripts › Add a script, the script LinkedIn Insight Tag: the label of one of its settings. Short.
        label: say({ id: "m47hxbpl", defaultMessage: "Partner ID" }),
      },
    },
  },
  hubspot: {
    // i18n: Scripts › Add a script, the script HubSpot tracking code: its name, in the list to pick from and on its card. Short.
    name: say({ id: "kg2vhq26", defaultMessage: "HubSpot tracking code" }),
    // i18n: Scripts › Add a script, the script HubSpot tracking code: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "zg3p0f0d", defaultMessage: "Visitor tracking, chat and pop-ups from HubSpot." }),
    settings: {
      portalId: {
        // i18n: Scripts › Add a script, the script HubSpot tracking code: the label of one of its settings. Short.
        label: say({ id: "p66v51wu", defaultMessage: "Hub ID" }),
      },
      region: {
        // i18n: Scripts › Add a script, the script HubSpot tracking code: the label of one of its settings. Short.
        label: say({ id: "b7exwwa7", defaultMessage: "Data region" }),
        // i18n: Scripts › Add a script, the script HubSpot tracking code: the hint under its “Data region” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "ge7rhy1f", defaultMessage: "Only for accounts outside North America, e.g. eu1." }),
      },
    },
  },
  "marketo-munchkin": {
    // i18n: Scripts › Add a script, the script Marketo Munchkin: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "k91ex8hx", defaultMessage: "Visitor tracking for Marketo." }),
    settings: {
      munchkinId: {
        // i18n: Scripts › Add a script, the script Marketo Munchkin: the label of one of its settings. Short.
        label: say({ id: "l9qx5tks", defaultMessage: "Munchkin ID" }),
      },
    },
  },
  plausible: {
    // i18n: Scripts › Add a script, the script Plausible: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "eqalt9w5", defaultMessage: "Privacy-friendly page analytics without cookies." }),
    settings: {
      scriptId: {
        // i18n: Scripts › Add a script, the script Plausible: the label of one of its settings. Short.
        label: say({ id: "dwuo3sm7", defaultMessage: "Script ID" }),
        // i18n: Scripts › Add a script, the script Plausible: the hint under its “Script ID” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "qzfa2xbz", defaultMessage: "From Site installation in Plausible's settings (the pa-….js file name). Sites set up before October 2025 can give the domain instead." }),
      },
      domain: {
        // i18n: Scripts › Add a script, the script Plausible: the label of one of its settings. Short.
        label: say({ id: "ygxiv9ke", defaultMessage: "Site domain (older script)" }),
      },
      host: {
        // i18n: Scripts › Add a script, the script Plausible: the label of one of its settings. Short.
        label: say({ id: "nprugqsd", defaultMessage: "Script address" }),
        // i18n: Scripts › Add a script, the script Plausible: the hint under its “Script address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "phmjk403", defaultMessage: "Only if you host Plausible yourself." }),
      },
    },
  },
  segment: {
    // i18n: Scripts › Add a script, the script Segment: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "h0cjta40", defaultMessage: "One stream of events sent on to your other tools." }),
    settings: {
      writeKey: {
        // i18n: Scripts › Add a script, the script Segment: the label of one of its settings. Short.
        label: say({ id: "wedwthco", defaultMessage: "Write key" }),
      },
    },
  },
  hotjar: {
    // i18n: Scripts › Add a script, the script Hotjar: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "hmbag6v1", defaultMessage: "Heatmaps and session recordings." }),
    settings: {
      siteId: {
        // i18n: Scripts › Add a script, the script Hotjar: the label of one of its settings. Short.
        label: say({ id: "nzt7vhhi", defaultMessage: "Site ID" }),
      },
    },
  },
  clarity: {
    // i18n: Scripts › Add a script, the script Microsoft Clarity: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "die7s17o", defaultMessage: "Heatmaps and session recordings." }),
    settings: {
      projectId: {
        // i18n: Scripts › Add a script, the script Microsoft Clarity: the label of one of its settings. Short.
        label: say({ id: "re9iitoa", defaultMessage: "Project ID" }),
      },
    },
  },
  intercom: {
    // i18n: Scripts › Add a script, the script Intercom: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "nihezkx8", defaultMessage: "The Intercom messenger." }),
    settings: {
      appId: {
        // i18n: Scripts › Add a script, the script Intercom: the label of one of its settings. Short.
        label: say({ id: "k0zaf4sr", defaultMessage: "App ID" }),
      },
      region: {
        // i18n: Scripts › Add a script, the script Intercom: the label of one of its settings. Short.
        label: say({ id: "cwyw4xi1", defaultMessage: "Data region" }),
        // i18n: Scripts › Add a script, the script Intercom: the hint under its “Data region” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "nc3j4pi9", defaultMessage: "Where your Intercom workspace is hosted: us (default), eu or au." }),
      },
    },
  },
  custom: {
    // i18n: Scripts › Add a script, the script Custom script: its name, in the list to pick from and on its card. Short.
    name: say({ id: "vp5axbvb", defaultMessage: "Custom script" }),
    // i18n: Scripts › Add a script, the script Custom script: one line about it, under its name in the list to pick from and on its card.
    description: say({ id: "mfgb9xdd", defaultMessage: "Any other script: a file to load, or code to run." }),
    settings: {
      src: {
        // i18n: Scripts › Add a script, the script Custom script: the label of one of its settings. Short.
        label: say({ id: "glz4p1k7", defaultMessage: "Script address" }),
      },
      inline: {
        // i18n: Scripts › Add a script, the script Custom script: the label of one of its settings. Short.
        label: say({ id: "g7lufniw", defaultMessage: "Code" }),
        // i18n: Scripts › Add a script, the script Custom script: the hint under its “Code” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: say({ id: "bl0s4pmr", defaultMessage: "Used when there is no script address. Runs as it is written." }),
      },
    },
  },
};

function entryIn<T extends { name: string; description: string; settings: FormProviderInfo["settings"] }>(entry: T, words: EntryWords | undefined, put: (said: Said) => string): T {
  if (!words) return entry;
  return {
    ...entry,
    ...(words.name ? { name: put(words.name) } : {}),
    description: put(words.description),
    settings: entry.settings.map((setting) => {
      const said = words.settings[setting.key];

      if (!said) return setting;
      return { ...setting, label: put(said.label), ...(said.help ? { help: put(said.help) } : {}), ...(said.placeholder ? { placeholder: put(said.placeholder) } : {}) };
    }),
  };
}

/** A built-in form destination with its words said by `put`; for the built-in plugin's entries only. */
export function formProviderIn<T extends FormProviderInfo>(entry: T, put: (said: Said) => string): T {
  return entryIn(entry, FORM_WORDS[entry.id], put);
}

/** A built-in script integration with its words said by `put`; for the built-in plugin's entries only. */
export function scriptIntegrationIn<T extends ScriptIntegrationInfo>(entry: T, put: (said: Said) => string): T {
  return entryIn(entry, SCRIPT_WORDS[entry.kind], put);
}
