import type { Subject } from "@/components/pages/notifications-view";
import { ComingSoon } from "@/components/shell/coming-soon";

/** The dashboard content for a subject. Sub-project 5 fills it in; the shape (subject in, content out) stays. */
export function DashboardView({ subject }: { subject: Subject }) {
  return (
    <div data-subject={subject.userId}>
      <ComingSoon title="Dashboard" phase={5} description="Your balance, top assets and allocation will appear here." />
    </div>
  );
}
