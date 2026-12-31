"use client";

import Link from "next/link";
import { useEffect, useState, type MouseEvent } from "react";
import styles from "./dashboard.module.css";

const safetyQueue = "/support?status=safety";
const defaultSection = "#overview";
const groups: ReadonlyArray<{ title: string; links: ReadonlyArray<readonly [string, string]> }> = [
  {
    title: "Platform",
    links: [
      [defaultSection, "Platform overview"],
      ["#accounts", "Account management"],
      ["#verification", "Handyman verification"],
      ["#fairprice", "FairPrice catalogue"]
    ]
  },
  {
    title: "Bookings & payments",
    links: [
      ["#jobs-bookings", "Jobs & bookings"],
      ["#cancellations", "Cancellation requests"],
      ["#payouts", "Payouts"],
      ["/admin/revenue", "Revenue"]
    ]
  },
  {
    title: "Support & communications",
    links: [
      [safetyQueue, "Active safety concerns"],
      ["/support", "Support queue"],
      ["/admin/saved-replies", "Saved replies"],
      ["/admin/marketing", "Marketing campaigns"]
    ]
  }
];
const sections = new Map(groups.flatMap(group => group.links).filter(([href]) => href.startsWith("#")));

function openSection(anchor: string) {
  const section = document.getElementById(anchor.slice(1));
  if (section instanceof HTMLDetailsElement) {
    section.open = true;
    return section;
  }
}

export default function AdminSectionNav({ safetyCount }: { safetyCount: number | null }) {
  const [activeSection, setActiveSection] = useState(defaultSection);
  const [expanded, setExpanded] = useState(false);
  const hasSafetyConcerns = safetyCount !== null && safetyCount > 0;

  useEffect(() => {
    function syncSection() {
      const anchor = window.location.hash;
      if (sections.has(anchor)) {
        setActiveSection(anchor);
        openSection(anchor)?.scrollIntoView({ block: "start", behavior: "instant" });
      } else {
        setActiveSection(defaultSection);
      }
    }

    syncSection();
    window.addEventListener("hashchange", syncSection);
    return () => window.removeEventListener("hashchange", syncSection);
  }, []);

  function activate(event: MouseEvent<HTMLAnchorElement>, anchor: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const section = openSection(anchor);
    if (!section) return;

    event.preventDefault();
    if (window.location.hash !== anchor) window.history.pushState(window.history.state, "", anchor);
    setActiveSection(anchor);
    setExpanded(false);
    // Wait until the compact menu has closed so the section is in its final position.
    requestAnimationFrame(() => {
      section.querySelector("summary")?.focus({ preventScroll: true });
      section.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }

  return (
    <aside className={styles.menu}>
      <p className={styles.menuTitle}>Admin menu</p>
      <button type="button" className={styles.menuToggle} aria-controls="admin-menu-links" aria-expanded={expanded}
        onClick={() => setExpanded(open => !open)}>
        <span>
          <span className={styles.menuToggleTitle}>Admin menu</span>
          <span className={styles.menuCurrent}>{sections.get(activeSection)}</span>
        </span>
        {hasSafetyConcerns && <span className={styles.safetyNotice}>{safetyCount} active safety {safetyCount === 1 ? "concern" : "concerns"}</span>}
      </button>
      <nav id="admin-menu-links" className={styles.menuLinks} data-expanded={expanded} aria-label="Admin menu">
        {groups.map(({ title, links }) => (
          <div className={styles.menuGroup} key={title}>
            <h2 className={styles.groupTitle}>{title}</h2>
            <ul className={styles.linkList} role="list">
              {links.map(([href, label]) => (
                <li key={href}>
                  {sections.has(href) ? (
                    <a href={href} className={styles.menuLink} aria-current={href === activeSection ? "location" : undefined}
                      onClick={event => activate(event, href)}>{label}</a>
                  ) : (
                    <Link href={href} className={styles.menuLink} data-urgent={href === safetyQueue && hasSafetyConcerns ? true : undefined}>
                      <span>{label}</span>
                      {href === safetyQueue && safetyCount !== null && <span className={styles.safetyCount}>{safetyCount}</span>}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {safetyCount === null && <p className={styles.menuNotice} role="alert">Safety count unavailable.</p>}
        <div className={styles.menuFooter}>
          <Link href="/" className={styles.menuLink}>HGO home</Link>
        </div>
      </nav>
    </aside>
  );
}
