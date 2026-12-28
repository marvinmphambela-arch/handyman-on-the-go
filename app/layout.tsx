import type { Metadata } from "next";
import Script from "next/script";
import Link from "next/link";
import "./globals.css";
import StartupLogo from "./startup-logo";
import styles from "./loading.module.css";

const ipadViewportSizes = [
  [744, 1133], [768, 1024], [810, 1080], [820, 1180], [834, 1112],
  [834, 1194], [834, 1210], [1024, 1366], [1032, 1376],
];

export const metadata: Metadata = {
  title: "Handyman on the Go™ | Your Home. Your Choice. Your Handyman.",
  description: "A smarter way to connect with local home-service professionals across Gauteng, South Africa.",
  icons: { icon: "/hgo-home-192.png?v=2", apple: "/hgo-home-192.png?v=2" },
  appleWebApp: {
    capable: true,
    title: "HGO",
    startupImage: ipadViewportSizes.flatMap(([width, height]) =>
      ["portrait", "landscape"].map(orientation => ({
        url: `/startup/ipad-${width}x${height}-${orientation}.png?v=2`,
        media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: 2) and (orientation: ${orientation})`,
      }))
    ),
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-ZA">
      <body>
        <Script id="capture-hgo-install" strategy="beforeInteractive">{`
          window.addEventListener("beforeinstallprompt", function (event) {
            event.preventDefault();
            window.hgoInstallPrompt = event;
          });
          window.addEventListener("appinstalled", function () {
            delete window.hgoInstallPrompt;
          });
        `}</Script>
        <div className={`${styles.screen} ${styles.startupSplash}`} aria-hidden="true">
          <StartupLogo />
        </div>
        {children}
        <footer className="site-policy-footer">
          <nav className="container site-resources" aria-label="Help and policies">
            <Link href="/help">Help</Link>
            <Link href="/policies">Policies</Link>
          </nav>
        </footer>
      </body>
    </html>
  );
}
