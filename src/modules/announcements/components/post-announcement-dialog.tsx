"use client";

import { Megaphone } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { AnnouncementComposer } from "./announcement-composer";

type ComposerProps = React.ComponentProps<typeof AnnouncementComposer>;

export function PostAnnouncementDialog(props: Omit<ComposerProps, "onSaved" | "compact">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Megaphone data-icon="inline-start" /> Post announcement
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Post announcement</DialogTitle>
            <DialogDescription>
              Everyone in the audience gets a notification. Urgent ones are also emailed.
            </DialogDescription>
          </DialogHeader>
          <AnnouncementComposer {...props} compact onSaved={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
