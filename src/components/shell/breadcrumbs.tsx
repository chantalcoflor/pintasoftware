"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { NAV } from "@/config/nav";

const TITLES = new Map<string, string>(
  NAV.flatMap((g) => g.items.map((i) => [i.href, i.title] as const)),
);
const SEGMENT_LABELS: Record<string, string> = {
  admin: "Admin",
  engineering: "Engineering",
  it: "IT",
  me: "Me",
  hr: "HR",
  new: "New",
};

function label(href: string, segment: string) {
  if (TITLES.has(href)) return TITLES.get(href)!;
  if (SEGMENT_LABELS[segment]) return SEGMENT_LABELS[segment];
  if (/^c[a-z0-9]{20,}$/.test(segment)) return "Details";
  const s = decodeURIComponent(segment).replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function Breadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length <= 1) return null;
  const crumbs = parts.map((seg, i) => {
    const href = `/${parts.slice(0, i + 1).join("/")}`;
    return { href, label: label(href, seg) };
  });
  return (
    <Breadcrumb className="hidden md:block">
      <BreadcrumbList>
        {crumbs.map((c, i) => (
          <Fragment key={c.href}>
            {i > 0 ? <BreadcrumbSeparator /> : null}
            <BreadcrumbItem>
              {i === crumbs.length - 1 ? (
                <BreadcrumbPage>{c.label}</BreadcrumbPage>
              ) : (
                <BreadcrumbLink render={<Link href={c.href} />}>{c.label}</BreadcrumbLink>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
