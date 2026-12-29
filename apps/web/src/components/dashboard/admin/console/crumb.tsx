"use client";

import { usePathname } from "next/navigation";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { visibleAdminGroups } from "./nav";
import { isActivePage } from "./sidebar";

/** "Marketplace / Projects" in the top bar, read from the menu itself. */
export function AdminCrumb() {
  const pathname = usePathname();
  const { access } = useAdminAccess();
  for (const group of visibleAdminGroups(access)) {
    const item = group.items.find((i) => isActivePage(pathname, i.href));
    if (item) {
      return (
        <p className="console-crumb">
          <span className="max-sm:hidden">{group.label}</span>
          <span className="max-sm:hidden" aria-hidden>/</span>
          <b>{item.label}</b>
        </p>
      );
    }
  }
  return <p className="console-crumb"><b>Admin</b></p>;
}
