import type { Metadata } from "next";
import { brand } from "@/config/brand";
import { LandingNav } from "@/components/landing/landing-nav";
import {
  EarnSection,
  FactsSection,
  FaqSection,
  FinalCta,
  Hero,
  HowItWorksSection,
  LandingFooter,
  MarketsSection,
  ToolsSection,
  TradeSection,
} from "@/components/landing/landing-sections";
import { redirectIfSignedIn } from "@/lib/session";
import "./landing.css";

const title = `${brand.name}: Trade on Real Accounts & Pratice with demo`;
const description =
  "Prime Stone Capitals blends advanced power with simplicity, offering strong security, 24/7 support, and an intuitive trading platform.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { title, description, type: "website", siteName: brand.name },
};

// Signed-in visitors are sent to their dashboard, so this page is rendered per request.
export const dynamic = "force-dynamic";

export default async function Home() {
  await redirectIfSignedIn("/dashboard");
  return (
    <div className="lp-root min-h-screen">
      <LandingNav />
      <main>
        <Hero />
        <MarketsSection />
        <TradeSection />
        <EarnSection />
        <ToolsSection />
        <HowItWorksSection />
        <FactsSection />
        <FaqSection />
        <FinalCta />
      </main>
      <LandingFooter />
    </div>
  );
}
