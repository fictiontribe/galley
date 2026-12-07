import { useIntl } from "react-intl";
import { ProofMark } from "@/ui";

/** One quiet line under a generate form: what of the brand rides along with the description. */
export function BrandDirectionNote({ direction }: { direction: string | null }) {
  const intl = useIntl();
  if (!direction) return null;
  const short = direction.length > 140 ? `${direction.slice(0, 139).trimEnd()}…` : direction;
  return (
    <p className="g-margin-note" title={direction}>
      <ProofMark kind="reg" />
      <span>
        {intl.formatMessage(
          /* i18n: Note under an image or video generator's form: the brand's direction for pictures, sent with the
             description. {direction} is that direction in the site's own words, shortened (e.g. "Warm daylight, real
             workshops, no stock poses"). Brand is the site's measured colors, fonts and voice. */
          { id: "ibvz86pe", defaultMessage: "Made to the site’s brand: “{direction}”" },
          { direction: short },
        )}
      </span>
    </p>
  );
}
