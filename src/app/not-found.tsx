import { Compass } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-3">
        <Logo size="lg" />
        <span className="mt-6 flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Compass aria-hidden className="size-6" />
        </span>
        <h1 className="text-xl font-semibold">We could not find that page</h1>
        <p className="text-sm text-muted-foreground">The address may be wrong, or the page may have moved.</p>
        <Button asChild className="mt-2"><Link href="/">Go to the homepage</Link></Button>
      </div>
    </main>
  );
}
