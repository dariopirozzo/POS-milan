"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getStoredAuthSession } from "@/lib/auth/session";
import { employeePage, useRole } from "@/lib/auth/access";

export function AccessGate({ children }: { children: React.ReactNode }) {
  const role = useRole();
  const path = usePathname();
  const router = useRouter();
  const publicPage = path === "/login" || path === "/";
  const blocked = role === "employee" && !employeePage(path) && !publicPage;
  useEffect(() => {
    if (!publicPage && !getStoredAuthSession()) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (blocked) router.replace("/pos");
  }, [blocked, path, publicPage, role, router]);
  return !publicPage && (!role || blocked) ? null : children;
}
