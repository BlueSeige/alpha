import { inferAdditionalFields, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { auth } from "@/lib/auth";

export const authClient = createAuthClient({
  plugins: [
    inferAdditionalFields<typeof auth>(),
    twoFactorClient({
      onTwoFactorRedirect() {
        // Keep ?next= so the user lands where they were going once the code is accepted.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- the plugin calls this outside React; a full load is intended
        window.location.href = `/login/two-factor${window.location.search}`;
      },
    }),
  ],
});
