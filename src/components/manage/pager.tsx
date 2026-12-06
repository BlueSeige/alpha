import Link from "next/link";

export function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const link = "rounded-lg bg-secondary px-3 py-2 text-sm hover:bg-secondary/70";
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
      <span>Page {page} of {pages}</span>
      <span className="flex gap-2">
        {page > 1 && <Link className={link} href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className={link} href={href(page + 1)}>Next</Link>}
      </span>
    </div>
  );
}
