"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function NavLink({ href, children, exact = false, className }: { href: string; children: ReactNode; exact?: boolean; className?: string }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "nav-underline rounded-lg px-2.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
        active ? "bg-sky text-navy" : "text-slate-600 hover:bg-sky hover:text-navy",
        className,
      )}
    >
      {children}
    </Link>
  );
}
