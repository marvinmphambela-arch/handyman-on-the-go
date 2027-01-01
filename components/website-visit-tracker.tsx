"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { recordWebsiteVisit } from "@/lib/website-visit";

export default function WebsiteVisitTracker() {
  const pathname = usePathname();
  useEffect(() => {
    void recordWebsiteVisit();
  }, [pathname]);
  return null;
}
