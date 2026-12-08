import type { Metadata } from "next";
import Link from "next/link";
import { EarnProductForm } from "@/components/manage/earn-product-form";
import { prisma } from "@/lib/db";
import { listEarnProducts } from "@/lib/earn/admin";
import { CAPTIONS, EARN_KIND_INFO, EARN_KINDS, parseEarnKind } from "@/lib/earn/labels";
import { requireAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Earn products" };

export default async function EarnAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const raw = (await searchParams).kind;
  const kind = parseEarnKind(Array.isArray(raw) ? raw[0] : raw) ?? "STAKE";
  const { products, assets } = await listEarnProducts(prisma, admin.id, kind);
  const info = EARN_KIND_INFO[kind];
  return (
    <section className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Earn products</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The return of each product is entered here by hand and paid once, when the term ends. Editing a product does not change positions that are already open. {CAPTIONS.rates}
        </p>
      </div>
      <nav aria-label="Product type" className="flex flex-wrap gap-2">
        {EARN_KINDS.map((k) => (
          <Link
            key={k}
            href={`/manage/earn?kind=${k}`}
            aria-current={k === kind ? "page" : undefined}
            className={cn("rounded-lg px-3 py-1.5 text-sm", k === kind ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground")}
          >
            {EARN_KIND_INFO[k].label}
          </Link>
        ))}
      </nav>
      <div className="rounded-xl border border-border p-4">
        <h2 className="mb-3 font-medium">Add a {info.productNoun} ({info.label})</h2>
        <EarnProductForm kind={kind} assets={assets} />
      </div>
      <div className="grid gap-4 md:grid-cols-2" data-testid="earn-products">
        {products.map((product) => (
          <div key={product.id} className="space-y-3 rounded-xl border border-border p-4">
            <h2 className="font-medium">
              {product.name}{" "}
              <span className="text-sm text-muted-foreground">
                {product.activePositions} active of {product.positions} {product.positions === 1 ? "position" : "positions"}{product.enabled ? "" : ", hidden"}
              </span>
            </h2>
            <EarnProductForm kind={kind} product={product} assets={assets} />
          </div>
        ))}
        {products.length === 0 && <p className="text-sm text-muted-foreground">No {info.label.toLowerCase()} products yet.</p>}
      </div>
    </section>
  );
}
