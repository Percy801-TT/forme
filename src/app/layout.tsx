import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import { AudioCacheRegistrar } from "@/components/audio-cache";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "For Me",
  description: "Personalized meditation for how you feel right now.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
    "mobile-web-app-capable": "yes",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body className="flex min-h-dvh flex-col bg-background font-sans text-foreground">
        <AuthProvider>
          <AudioCacheRegistrar />
          {children}
        </AuthProvider>
        {/* TODO: 上线前删除 Eruda 调试工具 */}
        <script src="https://cdn.jsdelivr.net/npm/eruda" />
        <script
          dangerouslySetInnerHTML={{
            __html: "eruda.init();",
          }}
        />
      </body>
    </html>
  );
}
