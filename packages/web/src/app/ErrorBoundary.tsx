import { Component, type ErrorInfo, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Button, ErrorState } from "@/ui";

interface Props {
  children: ReactNode;
  /** Changing this resets the boundary (pass the route path). */
  resetKey?: string;
}

interface State {
  error: unknown;
}

/** Catches a screen that crashed while rendering, so the rest of the app keeps working. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  override componentDidUpdate(previous: Props): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("Screen crashed", error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return <ScreenCrashed error={this.state.error} onRetry={() => this.setState({ error: null })} />;
  }
}

function ScreenCrashed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const intl = useIntl();
  return (
    <div className="app-screen app-screen--center">
      <ErrorState
        // i18n: Error title when a screen crashed while showing; the rest of the app keeps working.
        title={intl.formatMessage({ id: "svouhgq8", defaultMessage: "This screen couldn’t be shown" })}
        error={error}
        // i18n: Under “This screen couldn’t be shown”. Reload screen and Go back are the buttons below it.
        message={intl.formatMessage({ id: "k1u1m5um", defaultMessage: "Your changes are safe — nothing was lost. Reload the screen, or go back and try again." })}
        onRetry={onRetry}
        // i18n: Button under “This screen couldn’t be shown”: shows the screen again. Keep it short.
        retryLabel={intl.formatMessage({ id: "yewok7p9", defaultMessage: "Reload screen" })}
        actions={
          <Button size="sm" variant="quiet" onClick={() => window.history.back()}>
            {/* i18n: Button under “This screen couldn’t be shown”: back to the previous screen. Keep it short. */ intl.formatMessage({ id: "t7kt58c7", defaultMessage: "Go back" })}
          </Button>
        }
      />
    </div>
  );
}
