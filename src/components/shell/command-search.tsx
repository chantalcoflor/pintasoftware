"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { NavGroup } from "@/config/nav";

import { NAV_ICONS } from "./icons";
import { globalSearch, type SearchHit } from "./search-actions";

export function CommandSearch({ groups, homePath }: { groups: NavGroup[]; homePath: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const t = setTimeout(
      () => startTransition(async () => setHits(await globalSearch(query))),
      200,
    );
    return () => clearTimeout(t);
  }, [query]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };
  const shownHits = query.trim().length < 2 ? [] : hits;
  const grouped = Object.groupBy(shownHits, (h) => h.group);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border bg-muted/60 px-3 text-sm text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-label="Search (Ctrl+K)"
      >
        <Search className="size-4" />
        <span className="hidden sm:inline">Search employees, customers, jobs…</span>
        <span className="sm:hidden">Search</span>
        <kbd className="ml-auto hidden rounded border bg-background px-1.5 font-mono text-[10px] sm:inline">
          Ctrl K
        </kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search Pinta"
        description="Search people, customers, leads, jobs and pages"
      >
        <CommandInput
          placeholder="Type a name, number or page…"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          <CommandEmpty>{pending ? "Searching…" : "No results."}</CommandEmpty>
          {Object.entries(grouped).map(([group, items]) => (
            <CommandGroup key={group} heading={group}>
              {items?.map((h) => (
                <CommandItem
                  key={h.href}
                  value={`${h.label} ${h.hint ?? ""}`}
                  onSelect={() => go(h.href)}
                >
                  <span className="truncate">{h.label}</span>
                  {h.hint ? (
                    <span className="ml-auto truncate text-xs text-muted-foreground">{h.hint}</span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
          {groups.map((g) => (
            <CommandGroup key={g.label} heading={g.label ? `Pages · ${g.label}` : "Pages"}>
              {g.items.map((i) => {
                const Icon = NAV_ICONS[i.icon] ?? NAV_ICONS.House!;
                const href = i.href === "/home" ? homePath : i.href;
                return (
                  <CommandItem
                    key={`${g.label}-${i.href}`}
                    value={`${g.label} ${i.title} ${i.href}`}
                    onSelect={() => go(href)}
                  >
                    <Icon />
                    {i.title}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
