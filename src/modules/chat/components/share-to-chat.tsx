"use client";

import { Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { shareRecordAction } from "../actions";

/** "Share in chat" for a Pinta record; the receiver still needs permission to open it. */
export function ShareToChat({ type, id, label, chats }: { type: string; id: string; label: string; chats: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState(chats[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Share2 data-icon="inline-start" /> Share in chat
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share in chat</DialogTitle>
            <DialogDescription>{label}. People who can&apos;t open it in Pinta see only the title.</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1.5 text-sm font-medium">
            Conversation
            <select className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm" value={chatId} onChange={(e) => setChatId(e.target.value)}>
              {chats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Message (optional)
            <textarea className="min-h-20 w-full rounded-lg border border-input bg-transparent p-2 text-sm" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <Button
            className="min-h-11"
            disabled={pending || !chatId}
            onClick={() =>
              start(async () => {
                const r = await shareRecordAction(chatId, type, id, note);
                if (!r.ok) return void toast.error(r.error);
                setOpen(false);
                setNote("");
                toast.success("Shared.");
                router.push(`/chat?c=${chatId}`);
              })
            }
          >
            Share
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
