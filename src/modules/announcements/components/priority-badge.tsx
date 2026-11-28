import { StatusBadge } from "@/components/common/status-badge";

export function PriorityBadge({ priority, system }: { priority: string; system?: boolean }) {
  if (system) return <StatusBadge status="SYSTEM" tone="info" label="System notice" />;
  if (priority === "URGENT") return <StatusBadge status="URGENT" tone="danger" label="Urgent" />;
  if (priority === "IMPORTANT")
    return <StatusBadge status="IMPORTANT" tone="warning" label="Important" />;
  return null;
}
