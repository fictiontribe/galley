import { useIntl } from "react-intl";

export interface SpinnerProps {
  /** What is happening, for screen readers. */
  label?: string;
  className?: string;
}

/** The working mark: stet dots — "let it stand", wait for it. */
export function Spinner({ label, className }: SpinnerProps) {
  const intl = useIntl();
  return (
    <span
      className={className ? `g-dots ${className}` : "g-dots"}
      role="img"
      aria-label={label ?? /* i18n: Screen reader label of a spinner when nothing more specific is said about what is happening. */ intl.formatMessage({ id: "hmdygr0u", defaultMessage: "Working" })}
    >
      <i />
      <i />
      <i />
    </span>
  );
}
