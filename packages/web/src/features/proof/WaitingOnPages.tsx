import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { PostPendingView } from "@galley/core/workflow/types";
import { FilePath } from "@/components/FileChangeRow";
import { useChanges } from "@/lib/stores/changes";
import { Badge, type BadgeTone } from "@/ui";

const NONE: PostPendingView[] = [];

function stateOf(post: PostPendingView): { state: "added" | "modified" | "deleted" | "held"; tone: BadgeTone } {
  if (post.file.kind === "held") return { state: "held", tone: "info" };
  const status = post.file.change.status;
  return { state: status, tone: status === "added" ? "insert" : status === "deleted" ? "delete" : "change" };
}

/**
 * Under Proof's site files: the pages and posts that wait to be published
 * from their own pages, each a link there. Read-only: Proof's Publish and
 * Discard never touch them.
 */
export function WaitingOnPages({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const posts = useChanges((s) => s.pending?.posts ?? NONE);
  if (posts.length === 0) return null;
  // i18n: Heading on Proof over the pages and posts that wait to be published, each from its own page (not from Proof).
  const label = intl.formatMessage({ id: "slg5x86o", defaultMessage: "Waiting on their own pages" });
  return (
    <section className="proof-group proof-posts" aria-labelledby="proof-group-posts">
      <h2 id="proof-group-posts" className="g-eyebrow proof-group__title">
        {label} <span className="proof-group__count">{posts.length}</span>
      </h2>
      <p className="proof-posts__note">{/* i18n: Under “Waiting on their own pages” on Proof. */ intl.formatMessage({ id: "pexy3p9p", defaultMessage: "Each one is published from its own page. Open it there." })}</p>
      <ul className="proof-group__rows" aria-label={label}>
        {posts.map((post) => {
          const { state, tone } = stateOf(post);
          return (
            <li key={post.entry} className="g-file proof-post">
              <Badge tone={tone}>
                {intl.formatMessage(
                  /* i18n: Chip on a row of “Waiting on their own pages” on Proof: the page is new, edited, deleted, or in a scheduled
                     release. Short. */
                  { id: "ttx7hzpf", defaultMessage: "{state, select, added {New} deleted {Deleted} held {Scheduled} other {Edited}}" },
                  { state },
                )}
              </Badge>
              <span className="g-file__main">
                <Link className="g-file__title g-link" to={`/sites/${siteId}/edit?path=${encodeURIComponent(post.entry)}`}>
                  {post.title}
                </Link>
                <FilePath path={post.entry} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
