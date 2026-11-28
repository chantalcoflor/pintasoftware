"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { setTaskDoneAction } from "../task-actions";

export interface TaskItem {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
}

export function TaskList({ tasks }: { tasks: TaskItem[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!tasks.length) return <p className="text-sm text-muted-foreground">All caught up.</p>;
  return (
    <ul className="divide-y">
      {tasks.map((t) => (
        <li key={t.id} className="flex items-start gap-3 py-2.5 first:pt-0">
          <div className="min-w-0 flex-1">
            {t.href ? (
              <Link href={t.href} className="text-sm font-medium hover:underline">
                {t.title}
              </Link>
            ) : (
              <p className="text-sm font-medium">{t.title}</p>
            )}
            {t.body ? <p className="mt-0.5 text-xs text-muted-foreground">{t.body}</p> : null}
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            aria-label={`Mark done: ${t.title}`}
            onClick={() =>
              start(async () => {
                const r = await setTaskDoneAction(t.id, true);
                if (r.ok) {
                  toast.success("Task done");
                  router.refresh();
                } else toast.error(r.error ?? "Couldn't update the task.");
              })
            }
          >
            <Check data-icon="inline-start" /> Done
          </Button>
        </li>
      ))}
    </ul>
  );
}
