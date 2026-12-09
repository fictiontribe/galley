/**
 * The built-in catalogue's words (core kit-catalog.ts) in the app's language,
 * by entry id and setting key. kit-catalog.ts keeps them in English, and the
 * browser never carries the server's catalog, so the app says them from its
 * own messages here. Only for the built-in entries: a plugin's keep the
 * words it wrote. test/plugins/kit-words.test.ts holds the English here to
 * kit-catalog's.
 */
import type { FormProviderInfo, ScriptIntegrationInfo } from "@galley/core/kit";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

interface EntryWords {
  name?: Descriptor;
  description: Descriptor;
  settings: Record<string, { label: Descriptor; help?: Descriptor; placeholder?: Descriptor }>;
}

const FORM_WORDS: Record<string, EntryWords> = {
  galley: {
    // i18n: Forms › Where it goes, the destination Galley inbox: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "qe6kcft4", defaultMessage: "Submissions arrive in this app's inbox, with e-mail alerts and forwarding. The default." }),
    settings: {
      endpoint: {
        // i18n: Forms › Where it goes, the destination Galley inbox: the label of one of its settings. Short.
        label: message({ id: "maf5l71o", defaultMessage: "Capture address" }),
        // i18n: Forms › Where it goes, the destination Galley inbox: the hint under its “Capture address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "fytmg1f5", defaultMessage: "Leave empty to use the address set once for the whole site." }),
      },
    },
  },
  hubspot: {
    // i18n: Forms › Where it goes, the destination HubSpot: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "vr4s3xc2", defaultMessage: "Sends to a HubSpot form, so its workflows, lists and notifications run as usual." }),
    settings: {
      portalId: {
        // i18n: Forms › Where it goes, the destination HubSpot: the label of one of its settings. Short.
        label: message({ id: "t3jv8eil", defaultMessage: "Hub ID" }),
      },
      formId: {
        // i18n: Forms › Where it goes, the destination HubSpot: the label of one of its settings. Short.
        label: message({ id: "u95h1kxe", defaultMessage: "Form ID" }),
      },
      region: {
        // i18n: Forms › Where it goes, the destination HubSpot: the label of one of its settings. Short.
        label: message({ id: "k50hlaci", defaultMessage: "Data region" }),
        // i18n: Forms › Where it goes, the destination HubSpot: the hint under its “Data region” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "gf9v4oh0", defaultMessage: "Only for accounts outside North America, e.g. eu1." }),
      },
    },
  },
  marketo: {
    // i18n: Forms › Where it goes, the destination Marketo: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "z13t5y5y", defaultMessage: "Submits through a Marketo form, keeping its validation, known-visitor matching and campaigns." }),
    settings: {
      munchkinId: {
        // i18n: Forms › Where it goes, the destination Marketo: the label of one of its settings. Short.
        label: message({ id: "vu9bi9j3", defaultMessage: "Munchkin ID" }),
      },
      formId: {
        // i18n: Forms › Where it goes, the destination Marketo: the label of one of its settings. Short.
        label: message({ id: "phnmgz0x", defaultMessage: "Form ID" }),
      },
      host: {
        // i18n: Forms › Where it goes, the destination Marketo: the label of one of its settings. Short.
        label: message({ id: "b0me6za7", defaultMessage: "Marketo address" }),
        // i18n: Forms › Where it goes, the destination Marketo: the hint under its “Marketo address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "oenqry7e", defaultMessage: "Where your Marketo forms are served from (a landing-page domain or app-xx.marketo.com)." }),
      },
    },
  },
  salesforce: {
    // i18n: Forms › Where it goes, the destination Salesforce: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "ngtjzslf", defaultMessage: "Creates a lead with Web-to-Lead." }),
    settings: {
      orgId: {
        // i18n: Forms › Where it goes, the destination Salesforce: the label of one of its settings. Short.
        label: message({ id: "xouykjz7", defaultMessage: "Organization ID" }),
      },
      returnUrl: {
        // i18n: Forms › Where it goes, the destination Salesforce: the label of one of its settings. Short.
        label: message({ id: "s1qrmwgz", defaultMessage: "Return address" }),
        // i18n: Forms › Where it goes, the destination Salesforce: the hint under its “Return address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "scwstj7s", defaultMessage: "Optional. Salesforce sends the visitor here after it accepts the lead." }),
      },
      mode: {
        // i18n: Forms › Where it goes, the destination Salesforce: the label of one of its settings. Short.
        label: message({ id: "bykq7ky5", defaultMessage: "Sending" }),
        // i18n: Forms › Where it goes, the destination Salesforce: the hint under its “Sending” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "domzbf6i", defaultMessage: "frame (default): sent in the background and the visitor stays on the page. navigate: the visitor goes to Salesforce and then to the return address." }),
      },
    },
  },
  pardot: {
    // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "oiurqr5r", defaultMessage: "Posts to an Account Engagement form handler." }),
    settings: {
      handlerUrl: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: message({ id: "gc45gm85", defaultMessage: "Form handler address" }),
      },
      successLocation: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: message({ id: "r1s1u987", defaultMessage: "Success location" }),
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the hint under its “Success location” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "gwlmewk6", defaultMessage: "Optional. The same address as the handler's Success Location. A page on this site lets the form tell success from failure." }),
      },
      errorLocation: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: message({ id: "vkauvk3m", defaultMessage: "Error location" }),
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the hint under its “Error location” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "v78ybv89", defaultMessage: "Optional. The same address as the handler's Error Location, on this site." }),
      },
      mode: {
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the label of one of its settings. Short.
        label: message({ id: "lljutw64", defaultMessage: "Sending" }),
        // i18n: Forms › Where it goes, the destination Pardot (Account Engagement): the hint under its “Sending” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "eakycs32", defaultMessage: "frame (default) or navigate, as for Salesforce." }),
      },
    },
  },
  webhook: {
    // i18n: Forms › Where it goes, the destination Webhook: its name, in the list to pick from and on its card. Short.
    name: message({ id: "aq71jf0u", defaultMessage: "Webhook" }),
    // i18n: Forms › Where it goes, the destination Webhook: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "hcc4viqf", defaultMessage: "Posts the submission to any address — an automation tool, a function, your own service." }),
    settings: {
      url: {
        // i18n: Forms › Where it goes, the destination Webhook: the label of one of its settings. Short.
        label: message({ id: "vclivyzd", defaultMessage: "Address" }),
      },
      format: {
        // i18n: Forms › Where it goes, the destination Webhook: the label of one of its settings. Short.
        label: message({ id: "oittsc6w", defaultMessage: "Format" }),
        // i18n: Forms › Where it goes, the destination Webhook: the hint under its “Format” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "jtnv4ab2", defaultMessage: "json (default) or form." }),
      },
    },
  },
  mailto: {
    // i18n: Forms › Where it goes, the destination E-mail program: its name, in the list to pick from and on its card. Short.
    name: message({ id: "o1j012kf", defaultMessage: "E-mail program" }),
    // i18n: Forms › Where it goes, the destination E-mail program: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "tb443hiq", defaultMessage: "Opens the visitor's own mail program with the answers filled in. A last resort: nothing is stored." }),
    settings: {
      to: {
        // i18n: Forms › Where it goes, the destination E-mail program: the label of one of its settings. Short.
        label: message({ id: "nlmg1dt0", defaultMessage: "Send to" }),
      },
      subject: {
        // i18n: Forms › Where it goes, the destination E-mail program: the label of one of its settings. Short.
        label: message({ id: "dbjcvjew", defaultMessage: "Subject" }),
        // i18n: Forms › Where it goes, the destination E-mail program: an example in its empty “Subject” box: the subject of an e-mail a visitor sends.
        placeholder: message({ id: "m4h8r8bs", defaultMessage: "Website enquiry" }),
      },
    },
  },
};

const SCRIPT_WORDS: Record<string, EntryWords> = {
  gtm: {
    // i18n: Scripts › Add a script, the script Google Tag Manager: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "nl3ymvwf", defaultMessage: "One container that loads your other tags." }),
    settings: {
      containerId: {
        // i18n: Scripts › Add a script, the script Google Tag Manager: the label of one of its settings. Short.
        label: message({ id: "k60rst8t", defaultMessage: "Container ID" }),
      },
      noscript: {
        // i18n: Scripts › Add a script, the script Google Tag Manager: the label of one of its settings. Short.
        label: message({ id: "ed94edv3", defaultMessage: "No-JavaScript frame" }),
        // i18n: Scripts › Add a script, the script Google Tag Manager: the hint under its “No-JavaScript frame” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "hc0bmyup", defaultMessage: "Also add Google's older '<'noscript> frame after '<'body>. Only on pages where the container needs no consent." }),
      },
    },
  },
  ga4: {
    // i18n: Scripts › Add a script, the script Google Analytics 4: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "pd7489xa", defaultMessage: "Page views and events in Google Analytics." }),
    settings: {
      measurementId: {
        // i18n: Scripts › Add a script, the script Google Analytics 4: the label of one of its settings. Short.
        label: message({ id: "d9kt7pb3", defaultMessage: "Measurement ID" }),
      },
    },
  },
  "meta-pixel": {
    // i18n: Scripts › Add a script, the script Meta Pixel: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "sbfyx964", defaultMessage: "Conversion tracking for Facebook and Instagram ads." }),
    settings: {
      pixelId: {
        // i18n: Scripts › Add a script, the script Meta Pixel: the label of one of its settings. Short.
        label: message({ id: "ey9et6ij", defaultMessage: "Pixel ID" }),
      },
    },
  },
  "linkedin-insight": {
    // i18n: Scripts › Add a script, the script LinkedIn Insight Tag: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "wy7a9440", defaultMessage: "Conversion tracking and audiences for LinkedIn ads." }),
    settings: {
      partnerId: {
        // i18n: Scripts › Add a script, the script LinkedIn Insight Tag: the label of one of its settings. Short.
        label: message({ id: "l24hhi3z", defaultMessage: "Partner ID" }),
      },
    },
  },
  hubspot: {
    // i18n: Scripts › Add a script, the script HubSpot tracking code: its name, in the list to pick from and on its card. Short.
    name: message({ id: "cofe514p", defaultMessage: "HubSpot tracking code" }),
    // i18n: Scripts › Add a script, the script HubSpot tracking code: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "icqf15j4", defaultMessage: "Visitor tracking, chat and pop-ups from HubSpot." }),
    settings: {
      portalId: {
        // i18n: Scripts › Add a script, the script HubSpot tracking code: the label of one of its settings. Short.
        label: message({ id: "m86d71s0", defaultMessage: "Hub ID" }),
      },
      region: {
        // i18n: Scripts › Add a script, the script HubSpot tracking code: the label of one of its settings. Short.
        label: message({ id: "shj4rl0c", defaultMessage: "Data region" }),
        // i18n: Scripts › Add a script, the script HubSpot tracking code: the hint under its “Data region” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "c894jghu", defaultMessage: "Only for accounts outside North America, e.g. eu1." }),
      },
    },
  },
  "marketo-munchkin": {
    // i18n: Scripts › Add a script, the script Marketo Munchkin: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "i27vxy36", defaultMessage: "Visitor tracking for Marketo." }),
    settings: {
      munchkinId: {
        // i18n: Scripts › Add a script, the script Marketo Munchkin: the label of one of its settings. Short.
        label: message({ id: "zf16hv75", defaultMessage: "Munchkin ID" }),
      },
    },
  },
  plausible: {
    // i18n: Scripts › Add a script, the script Plausible: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "iaroy3tz", defaultMessage: "Privacy-friendly page analytics without cookies." }),
    settings: {
      scriptId: {
        // i18n: Scripts › Add a script, the script Plausible: the label of one of its settings. Short.
        label: message({ id: "uq5ihc57", defaultMessage: "Script ID" }),
        // i18n: Scripts › Add a script, the script Plausible: the hint under its “Script ID” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "ebutso62", defaultMessage: "From Site installation in Plausible's settings (the pa-….js file name). Sites set up before October 2025 can give the domain instead." }),
      },
      domain: {
        // i18n: Scripts › Add a script, the script Plausible: the label of one of its settings. Short.
        label: message({ id: "nntwwo7g", defaultMessage: "Site domain (older script)" }),
      },
      host: {
        // i18n: Scripts › Add a script, the script Plausible: the label of one of its settings. Short.
        label: message({ id: "fqakvl85", defaultMessage: "Script address" }),
        // i18n: Scripts › Add a script, the script Plausible: the hint under its “Script address” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "h6e4wuc7", defaultMessage: "Only if you host Plausible yourself." }),
      },
    },
  },
  segment: {
    // i18n: Scripts › Add a script, the script Segment: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "z7s4rimv", defaultMessage: "One stream of events sent on to your other tools." }),
    settings: {
      writeKey: {
        // i18n: Scripts › Add a script, the script Segment: the label of one of its settings. Short.
        label: message({ id: "jlv46emw", defaultMessage: "Write key" }),
      },
    },
  },
  hotjar: {
    // i18n: Scripts › Add a script, the script Hotjar: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "rceu76wa", defaultMessage: "Heatmaps and session recordings." }),
    settings: {
      siteId: {
        // i18n: Scripts › Add a script, the script Hotjar: the label of one of its settings. Short.
        label: message({ id: "x3x9igde", defaultMessage: "Site ID" }),
      },
    },
  },
  clarity: {
    // i18n: Scripts › Add a script, the script Microsoft Clarity: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "hjkcbeox", defaultMessage: "Heatmaps and session recordings." }),
    settings: {
      projectId: {
        // i18n: Scripts › Add a script, the script Microsoft Clarity: the label of one of its settings. Short.
        label: message({ id: "oyi475cl", defaultMessage: "Project ID" }),
      },
    },
  },
  intercom: {
    // i18n: Scripts › Add a script, the script Intercom: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "rjjt1igz", defaultMessage: "The Intercom messenger." }),
    settings: {
      appId: {
        // i18n: Scripts › Add a script, the script Intercom: the label of one of its settings. Short.
        label: message({ id: "ph3ca1de", defaultMessage: "App ID" }),
      },
      region: {
        // i18n: Scripts › Add a script, the script Intercom: the label of one of its settings. Short.
        label: message({ id: "vo4n7w1b", defaultMessage: "Data region" }),
        // i18n: Scripts › Add a script, the script Intercom: the hint under its “Data region” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "q6hijbds", defaultMessage: "Where your Intercom workspace is hosted: us (default), eu or au." }),
      },
    },
  },
  custom: {
    // i18n: Scripts › Add a script, the script Custom script: its name, in the list to pick from and on its card. Short.
    name: message({ id: "fg4ddz7i", defaultMessage: "Custom script" }),
    // i18n: Scripts › Add a script, the script Custom script: one line about it, under its name in the list to pick from and on its card.
    description: message({ id: "y3sjz0rh", defaultMessage: "Any other script: a file to load, or code to run." }),
    settings: {
      src: {
        // i18n: Scripts › Add a script, the script Custom script: the label of one of its settings. Short.
        label: message({ id: "l8i9m6cu", defaultMessage: "Script address" }),
      },
      inline: {
        // i18n: Scripts › Add a script, the script Custom script: the label of one of its settings. Short.
        label: message({ id: "sgz7437a", defaultMessage: "Code" }),
        // i18n: Scripts › Add a script, the script Custom script: the hint under its “Code” setting. Values in it that are typed as they are (such as frame, navigate, json, form, us, eu, au, eu1) stay as written.
        help: message({ id: "bw7idevd", defaultMessage: "Used when there is no script address. Runs as it is written." }),
      },
    },
  },
};

function spoken<T extends { name: string; description: string; settings: FormProviderInfo["settings"] }>(entry: T, words: EntryWords | undefined): T {
  if (!words) return entry;
  const say = (descriptor: Descriptor) => currentIntl().formatMessage(descriptor);
  return {
    ...entry,
    ...(words.name ? { name: say(words.name) } : {}),
    description: say(words.description),
    settings: entry.settings.map((setting) => {
      const said = words.settings[setting.key];
      if (!said) return setting;
      return { ...setting, label: say(said.label), ...(said.help ? { help: say(said.help) } : {}), ...(said.placeholder ? { placeholder: say(said.placeholder) } : {}) };
    }),
  };
}

/** A built-in form destination in the app's language. Only for built-in entries: the caller knows which those are. */
export function spokenFormProvider<T extends FormProviderInfo>(entry: T): T {
  return spoken(entry, FORM_WORDS[entry.id]);
}

/** A built-in script integration in the app's language. Only for built-in entries. */
export function spokenScriptIntegration<T extends ScriptIntegrationInfo>(entry: T): T {
  return spoken(entry, SCRIPT_WORDS[entry.kind]);
}
