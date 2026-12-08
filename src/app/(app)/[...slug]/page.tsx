import { notFound } from "next/navigation";

/** Any unknown address inside the signed-in app lands here, so the 404 renders with the app shell around it. */
export default function Page() {
  notFound();
}
