import { Crown } from "lucide-react";
import { isAdmin, type Role } from "@/lib/roles";
import { accountLabelFor } from "@/lib/user-display";

export function AccountLabel({ role }: { role: Role }) {
  if (isAdmin(role)) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-gold">
        {accountLabelFor(role)}
        <Crown className="size-3.5" />
      </span>
    );
  }
  return <span className="text-xs font-medium text-muted-foreground">{accountLabelFor(role)}</span>;
}
