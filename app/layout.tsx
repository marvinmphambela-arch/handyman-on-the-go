import type { Metadata } from "next";
import "./globals.css";
import StartupLogo from "./startup-logo";
import styles from "./loading.module.css";

export const metadata: Metadata = {
  title: "Handyman on the Go™ | Your Home. Your Choice. Your Handyman.",
  description: "A smarter way to connect with local home-service professionals across Gauteng, South Africa."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-ZA">
      <body>
        <div className={`${styles.screen} ${styles.startupSplash}`} aria-hidden="true">
          <StartupLogo />
        </div>
        {children}
      </body>
    </html>
  );
}
