import { useIntl } from "react-intl";
import { Link, useParams } from "react-router-dom";
import "./forms.css";
import { useTopBar } from "@/app/chrome";
import { useSite } from "@/lib/stores/site";
import { EmptyState, ErrorState, PageHeader, Skeleton, buttonClass } from "@/ui";
import { isApiFailure } from "@/lib/api";
import { formPath, formsCollection } from "./logic/locate";
import { useKitEntry } from "./file/KitFile";
import { AssistantPanel } from "./file/AssistantPanel";
import { SetupState } from "./file/SetupState";
import { FormBuilder } from "./editor/FormBuilder";
import { FormList } from "./list/FormList";

function Loading() {
  return (
    <div className="app-screen" aria-busy="true">
      <div className="app-screen__inner">
        <Skeleton width={120} height={12} />
        <Skeleton width={240} height={28} style={{ marginBlock: "var(--space-3) var(--space-6)" }} />
        <Skeleton lines={4} height={14} />
      </div>
    </div>
  );
}

function NoForms({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const siteName = useSite((s) => s.detail?.name) ?? /* i18n: Breadcrumb in the top bar: in place of the site's name while it isn't known yet. Short. */ intl.formatMessage({ id: "sg80ilkv", defaultMessage: "Site" });
  useTopBar({ crumbs: [{ label: siteName, to: `/sites/${siteId}` }, { label: /* i18n: Breadcrumb in the top bar: the Forms screen. Short. */ intl.formatMessage({ id: "th5lufzu", defaultMessage: "Forms" }) }] });
  return (
    <div className="kit-screen">
      <div className="app-screen">
        <div className="app-screen__inner">
          <PageHeader
            // i18n: Forms: the screen's heading.
            title={intl.formatMessage({ id: "kj9ik3fp", defaultMessage: "Forms" })}
          />
          <SetupState feature="forms" />
        </div>
      </div>
      <AssistantPanel siteId={siteId} />
    </div>
  );
}

function FormCrumbs({ siteId, formId }: { siteId: string; formId: string }) {
  const intl = useIntl();
  const siteName = useSite((s) => s.detail?.name) ?? /* i18n: Breadcrumb in the top bar: in place of the site's name while it isn't known yet. Short. */ intl.formatMessage({ id: "xos4po0g", defaultMessage: "Site" });
  useTopBar({
    crumbs: [
      { label: siteName, to: `/sites/${siteId}` },
      { label: /* i18n: Breadcrumb in the top bar: the Forms screen, before a form's id. Short. */ intl.formatMessage({ id: "sy7yyrtz", defaultMessage: "Forms" }), to: `/sites/${siteId}/forms` },
      { label: formId },
    ],
  });
  return null;
}

function OneForm({ siteId, path, formId }: { siteId: string; path: string; formId: string }) {
  const intl = useIntl();
  const entry = useKitEntry(siteId, path);
  const missing = entry.status === "error" && isApiFailure(entry.error) && entry.error.status === 404;
  if (entry.loading) {
    return (
      <>
        <FormCrumbs siteId={siteId} formId={formId} />
        <Loading />
      </>
    );
  }
  if (missing) {
    return (
      <div className="app-screen app-screen--center">
        <FormCrumbs siteId={siteId} formId={formId} />
        <EmptyState
          // i18n: Forms: the heading at a form's address when no form has that id.
          title={intl.formatMessage({ id: "yfcw33dw", defaultMessage: "There’s no form with this id." })}
          // i18n: Forms: under “There’s no form with this id.”. {id} is the form id from the address.
          body={intl.formatMessage({ id: "zak2nqv9", defaultMessage: "No file for “{id}” is in the site’s forms. It may have been renamed or deleted." }, { id: formId })}
          mark="dele"
          actions={
            <Link className={buttonClass("secondary")} to={`/sites/${siteId}/forms`}>
              {/* i18n: Forms: link back to the list of forms. Short. */ intl.formatMessage({ id: "kaaobhui", defaultMessage: "All forms" })}
            </Link>
          }
        />
      </div>
    );
  }
  if (!entry.data) {
    return (
      <div className="app-screen app-screen--center">
        <FormCrumbs siteId={siteId} formId={formId} />
        <ErrorState
          // i18n: Forms: when a form's file couldn't be loaded; a Try again button follows.
          title={intl.formatMessage({ id: "jp0mdvvu", defaultMessage: "Couldn’t open this form" })}
          error={entry.error}
          onRetry={() => void entry.refetch()}
        />
      </div>
    );
  }
  return <FormBuilder key={path} siteId={siteId} entry={entry.data} />;
}

/** /sites/:siteId/forms and /sites/:siteId/forms/:formId — the forms list and the form builder. */
export function FormsScreen() {
  const { siteId = "", formId } = useParams();
  const detail = useSite((s) => s.detail);
  if (!detail || detail.id !== siteId) return <Loading />;
  const collection = formsCollection(detail.model);
  if (!collection) return <NoForms siteId={siteId} />;
  if (formId) return <OneForm siteId={siteId} path={formPath(collection, formId)} formId={formId} />;
  return <FormList siteId={siteId} collection={collection} />;
}
