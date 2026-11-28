"use client";

import { CalendarPlus, Copy } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { generateCalendarFeedLink, revokeCalendarFeedLink } from "../actions";

/** Creates a private iCal link (shown once) for Google Calendar / Outlook. */
export function SubscribeDialog() {
  const [url, setUrl] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const generate = () =>
    start(async () => {
      const res = await generateCalendarFeedLink();
      if (!res.ok || !res.data)
        return void toast.error(res.ok ? "Couldn't create the link." : res.error);
      setUrl(res.data.url);
    });

  const revoke = () =>
    start(async () => {
      const res = await revokeCalendarFeedLink();
      if (!res.ok) return void toast.error(res.error);
      setUrl(null);
      toast.success("Calendar link turned off");
    });

  return (
    <Dialog onOpenChange={(o) => !o && setUrl(null)}>
      <DialogTrigger render={<Button variant="outline" />}>
        <CalendarPlus data-icon="inline-start" /> Subscribe (iCal)
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Pinta to your phone calendar</DialogTitle>
          <DialogDescription>
            Get a private link to paste into Google Calendar (Other calendars → From URL) or Outlook
            (Add calendar → From internet). Anyone with the link can see your calendar, so keep it
            to yourself.
          </DialogDescription>
        </DialogHeader>
        {url ? (
          <div className="grid gap-2">
            <div className="flex gap-2">
              <Input
                readOnly
                value={url}
                aria-label="Your private calendar link"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="outline"
                size="icon"
                aria-label="Copy link"
                onClick={() =>
                  void navigator.clipboard.writeText(url).then(() => toast.success("Link copied"))
                }
              >
                <Copy />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              This link is shown only once. Making a new one turns off the old one.
            </p>
          </div>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={revoke} disabled={pending} className="sm:mr-auto">
            Turn off my link
          </Button>
          <Button onClick={generate} disabled={pending}>
            {url ? "Reset link" : "Create my link"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
