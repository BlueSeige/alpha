import { ListChecks, PackageOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { recordCopyResultAction } from "@/actions/admin/earn";
import { TextField } from "@/components/auth/text-field";
import { ExpertAvatar, ProjectCover } from "@/components/earn/art";
import { ActionDialog } from "@/components/manage/action-dialog";
import { EarnProductForm } from "@/components/manage/earn-product-form";
import { EmptyState } from "@/components/ui/empty-state";
import { prisma } from "@/lib/db";
import { listResultsByExpert } from "@/lib/earn/copy";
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
  const results = kind === "COPY" ? await listResultsByExpert(prisma, products.map((p) => p.id), 50) : new Map();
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
        <h2 className="mb-3 font-medium">Add {/^[aeiou]/i.test(info.productNoun) ? "an" : "a"} {info.productNoun} ({info.label})</h2>
        <EarnProductForm kind={kind} assets={assets} />
      </div>
      <div className="grid gap-4 md:grid-cols-2" data-testid="earn-products">
        {products.map((product) => (
          <div key={product.id} className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex items-center gap-3">
              {product.kind === "COPY" && <ExpertAvatar id={product.id} name={product.name} artKey={product.art} imageId={product.imageId} className="size-12" />}
              {product.kind === "REAL_ESTATE" && <ProjectCover id={product.id} name={product.name} artKey={product.art} imageId={product.imageId} className="aspect-video h-12 w-auto shrink-0 rounded-md" />}
              <h2 className="min-w-0 font-medium">
                {product.name}{" "}
                <span className="text-sm text-muted-foreground">
                  {product.activePositions} active of {product.positions} {product.positions === 1 ? "position" : "positions"}{product.enabled ? "" : ", hidden"}
                </span>
              </h2>
            </div>
            {kind === "REAL_ESTATE" && (
              <p className="text-sm text-muted-foreground" data-testid={`units-${product.id}`}>
                {product.unitsSold} of {product.totalUnits ?? "unlimited"} shares sold.
              </p>
            )}
            <EarnProductForm kind={kind} product={product} assets={assets} />
            {kind === "COPY" && (
              <ActionDialog
                trigger="Results"
                title={`Results for ${product.name}`}
                description={`Each result is a percent of the amount of every copy that started before it. ${CAPTIONS.statistics} Results cannot be edited or deleted.`}
                action={recordCopyResultAction}
                submitLabel="Add result"
                testId={`copy-result-${product.id}`}
              >
                <input type="hidden" name="productId" value={product.id} />
                <ul className="max-h-48 space-y-1 overflow-y-auto text-sm" data-testid={`copy-results-${product.id}`}>
                  {(results.get(product.id) ?? []).map((r: { id: string; percent: string; reason: string; createdAt: Date }) => (
                    <li key={r.id} className="flex justify-between gap-3 border-b border-border py-1">
                      <span className="truncate">{r.createdAt.toISOString().slice(0, 10)} {r.reason}</span>
                      <span className="font-medium tabular-nums">{r.percent.startsWith("-") ? "" : "+"}{r.percent}%</span>
                    </li>
                  ))}
                  {(results.get(product.id) ?? []).length === 0 && <li><EmptyState icon={ListChecks} title="No results yet" description="Add the first result below." className="py-5" /></li>}
                </ul>
                <TextField label="Result (% of the amount, for example 5 or -2)" name="percent" inputMode="decimal" autoComplete="off" required />
                <TextField label="Reason (shown to users as the trade)" name="reason" maxLength={500} required />
              </ActionDialog>
            )}
          </div>
        ))}
        {products.length === 0 && <EmptyState icon={PackageOpen} title={`No ${info.label.toLowerCase()} products yet`} description="Create one with the form above." className="md:col-span-2" />}
      </div>
    </section>
  );
}
