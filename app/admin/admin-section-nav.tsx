"use client";

import { useEffect, useState } from "react";

export default function AdminSectionNav({ items }: { items: ReadonlyArray<readonly [string, string]> }) {
  const defaultSection = items[0][0];
  const [activeSection, setActiveSection] = useState(defaultSection);

  useEffect(() => {
    function syncSection() {
      const hash = window.location.hash.slice(1);
      const matchingItem = items.find(([id]) => id === hash);
      setActiveSection(matchingItem?.[0] ?? defaultSection);

      if (matchingItem) {
        const section = document.getElementById(matchingItem[0]);
        if (section instanceof HTMLDetailsElement) {
          section.open = true;
          section.scrollIntoView({ block: "start" });
        }
      }
    }

    syncSection();
    window.addEventListener("hashchange", syncSection);
    return () => window.removeEventListener("hashchange", syncSection);
  }, [defaultSection, items]);

  return (
    <nav className="admin-section-nav" aria-label="Admin dashboard sections">
      {items.map(([id, label]) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === activeSection ? "location" : undefined}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

            // Reopen the section even when its anchor is already in the URL.
            const section = document.getElementById(id);
            if (section instanceof HTMLDetailsElement) section.open = true;
            setActiveSection(id);
          }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
