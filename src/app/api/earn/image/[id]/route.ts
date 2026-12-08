import { prisma } from "@/lib/db";
import { readEarnImage } from "@/lib/earn/images";

/**
 * An expert or project picture uploaded by an administrator. Public on purpose (the pictures are shown on the homepage and to signed-out
 * visitors), served with the type that was verified from the file's bytes at upload. An id never changes content, so it caches forever.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const image = /^[A-Za-z0-9_-]{1,64}$/.test(id) ? await readEarnImage(prisma, id) : null;
  if (!image) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  return new Response(image.bytes, {
    headers: {
      "Content-Type": image.contentType,
      "Content-Length": String(image.size),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
