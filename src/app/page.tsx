import type { Metadata } from "next";
import { SiteHome } from "@/components/landing/site-home";
import { landingSerif } from "@/components/landing/font";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site";

const OG_IMAGE =
  "https://images.unsplash.com/photo-1495616811223-4d98c6e9c869?auto=format&fit=crop&w=1200&h=630&q=80";

export const metadata: Metadata = {
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
    siteName: "For Me",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        alt: "Calm sea under a warm dusk sky",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "For Me",
  applicationCategory: "HealthApplication",
  operatingSystem: "Web",
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  offers: [
    {
      "@type": "Offer",
      name: "7-Day Free Trial",
      price: "0",
      priceCurrency: "USD",
    },
    {
      "@type": "Offer",
      name: "Monthly",
      price: "14.99",
      priceCurrency: "USD",
    },
    {
      "@type": "Offer",
      name: "Yearly",
      price: "89.99",
      priceCurrency: "USD",
    },
  ],
};

export default function MarketingHomePage() {
  return (
    <>
      <SiteHome fontClass={landingSerif.variable} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
    </>
  );
}
