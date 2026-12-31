"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  {
    href: "/reels",
    label: "Reels",
    icon: "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM10 8.5v7l5.5-3.5Z",
  },
  {
    href: "/ideas",
    label: "Ideas",
    icon: "M9 18h6M10 21.5h4M8.5 15a6.5 6.5 0 1 1 7 0c-.6.4-.5 1.5-.5 3H9c0-1.5.1-2.6-.5-3Z",
  },
  {
    href: "/profile",
    label: "Profile",
    icon: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM3.5 21a8.5 6.5 0 0 1 17 0",
  },
];

export function Tabs() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="tabs">
      {tabs.map(({ href, label, icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : path.startsWith(`${href}/`) ? "true" : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={icon} />
          </svg>
          {label}
        </Link>
      ))}
    </nav>
  );
}
