import { AccountLabel } from "@/components/shell/account-label";
import { UserAvatar } from "@/components/shell/user-avatar";
import { fullName, showVerifiedBadge, type ShellUser } from "@/lib/user-display";

export function UserCard({ user }: { user: ShellUser }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-card p-3">
      <UserAvatar
        firstName={user.firstName}
        lastName={user.lastName}
        verified={showVerifiedBadge(user.verificationStatus)}
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{fullName(user)}</p>
        <AccountLabel role={user.role} />
      </div>
    </div>
  );
}
