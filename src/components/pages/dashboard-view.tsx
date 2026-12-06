import { MoveMoneyMenu } from "@/components/pages/move-money-menu";
import type { Subject } from "@/components/pages/notifications-view";
import { ComingSoon } from "@/components/shell/coming-soon";

/** The dashboard content for a subject. Sub-project 5 fills it in; the shape (subject in, content out) stays. */
export function DashboardView({ subject, readOnly = false }: { subject: Subject; readOnly?: boolean }) {
  return (
    <div data-subject={subject.userId}>
      {!readOnly && <div className="flex justify-end"><MoveMoneyMenu /></div>}
      <ComingSoon title="Dashboard" phase={5} description="Your balance, top assets and allocation will appear here." />
    </div>
  );
}
