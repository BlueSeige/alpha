import { Diamond } from "lucide-react";
import { initials } from "@/lib/user-display";
import { cn } from "@/lib/utils";

type UserAvatarProps = { firstName: string; lastName: string; verified: boolean; className?: string };

export function UserAvatar({ firstName, lastName, verified, className }: UserAvatarProps) {
  return (
    <span
      className={cn(
        "relative inline-grid size-11 shrink-0 place-items-center rounded-xl bg-secondary text-sm font-bold text-primary",
        className,
      )}
    >
      {initials(firstName, lastName)}
      {verified && (
        <Diamond
          data-testid="verified-badge"
          aria-label="Verified"
          className="absolute -bottom-1 -right-1 size-3.5 fill-[#cfe3ff] text-[#cfe3ff]"
        />
      )}
    </span>
  );
}
