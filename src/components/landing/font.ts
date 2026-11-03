import { Fraunces } from "next/font/google";

/** Serif used only on the marketing site. The app keeps Inter. */
export const landingSerif = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-landing-serif",
});
