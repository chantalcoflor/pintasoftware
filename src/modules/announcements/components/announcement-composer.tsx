"use client";

import { Globe, Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { saveAnnouncement, type ComposerState } from "../actions";
import type { AudienceKind } from "../audience";

import { Markdown } from "./markdown";

export interface ComposerInitial {
  id: string;
  title: string;
  body: string;
  audience: AudienceKind;
  roleKeys: string[];
  departmentIds: string[];
  priority: string;
  pinned: boolean;
  requiresAcknowledgement: boolean;
  /** "YYYY-MM-DDTHH:mm" Manila */
  publishAt: string;
  expiresAt: string;
}

export interface AnnouncementComposerProps {
  allowedAudiences: AudienceKind[];
  departments: Array<{ id: string; name: string }>;
  roles: Array<{ key: string; label: string }>;
  /** Department posters can only target this one */
  ownDepartmentId?: string | null;
  canPublishToWebsite?: boolean;
  initial?: ComposerInitial;
  /** Go to the announcement after saving (full page) instead of resetting (inline) */
  redirectOnSave?: boolean;
  compact?: boolean;
  /** Called after a successful save (e.g. to close a dialog). */
  onSaved?: () => void;
}

const AUDIENCE_LABEL: Record<AudienceKind, string> = {
  ALL: "Everyone",
  ROLES: "Specific roles",
  DEPARTMENTS: "Specific departments",
  PRIVATE: "Only me",
};

const field = "space-y-1.5";
const nativeSelect =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-3 pointer-coarse:h-11";
const checkboxCls = "accent-primary size-4";

export function AnnouncementComposer({
  allowedAudiences,
  departments,
  roles,
  ownDepartmentId,
  canPublishToWebsite = false,
  initial,
  redirectOnSave = false,
  compact = false,
  onSaved,
}: AnnouncementComposerProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);
  const [body, setBody] = useState(initial?.body ?? "");
  const [audience, setAudience] = useState<AudienceKind>(
    initial?.audience ?? allowedAudiences[0] ?? "ALL",
  );
  const [toWebsite, setToWebsite] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [state, action, pending] = useActionState<ComposerState, FormData>(
    async (prev, formData) => {
      const result = await saveAnnouncement(prev, formData);
      if (result.ok && result.id) {
        toast.success(initial ? "Announcement updated" : "Announcement posted");
        if (redirectOnSave) {
          router.push(`/announcements/${result.id}`);
        } else {
          formRef.current?.reset();
          setBody("");
          setToWebsite(false);
          router.refresh();
        }
        onSaved?.();
      }
      return result;
    },
    {},
  );

  const errors = [...(state.error ? [state.error] : []), ...(state.errors ?? [])];
  const deptLocked =
    !allowedAudiences.includes("ROLES") && audience === "DEPARTMENTS" && ownDepartmentId;

  return (
    <form
      ref={formRef}
      action={action}
      className="space-y-4"
      onSubmit={(e) => {
        if (toWebsite && !confirmed.current) {
          e.preventDefault();
          setConfirmOpen(true);
        }
        confirmed.current = false;
      }}
    >
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      {errors.length ? (
        <ul
          role="alert"
          className="space-y-0.5 rounded-lg bg-danger/10 px-3 py-2.5 text-sm text-danger"
        >
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}

      <div className={field}>
        <Label htmlFor="ann-title">Title</Label>
        <Input
          id="ann-title"
          name="title"
          required
          maxLength={160}
          defaultValue={initial?.title}
          placeholder="e.g. Plant closed on Dec 24"
        />
      </div>

      <div className={field}>
        <Label htmlFor="ann-body">Message</Label>
        <Tabs defaultValue="write">
          <TabsList>
            <TabsTrigger value="write">Write</TabsTrigger>
            <TabsTrigger value="preview">Preview</TabsTrigger>
          </TabsList>
          <TabsContent value="write" className="pt-2">
            <Textarea
              id="ann-body"
              name="body"
              required
              rows={compact ? 4 : 8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Markdown works: **bold**, - lists, [links](https://…)"
            />
          </TabsContent>
          <TabsContent value="preview" className="pt-2">
            <div className="min-h-24 rounded-lg border bg-muted/40 p-3">
              {body.trim() ? (
                <Markdown>{body}</Markdown>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className={field}>
          <Label htmlFor="ann-audience">Audience</Label>
          <select
            id="ann-audience"
            name="audience"
            className={nativeSelect}
            value={audience}
            onChange={(e) => setAudience(e.target.value as AudienceKind)}
          >
            {allowedAudiences.map((a) => (
              <option key={a} value={a}>
                {a === "DEPARTMENTS" && deptLocked ? "My department" : AUDIENCE_LABEL[a]}
              </option>
            ))}
          </select>
        </div>
        <div className={field}>
          <Label htmlFor="ann-priority">Priority</Label>
          <select
            id="ann-priority"
            name="priority"
            className={nativeSelect}
            defaultValue={initial?.priority ?? "NORMAL"}
          >
            <option value="NORMAL">Normal</option>
            <option value="IMPORTANT">Important</option>
            <option value="URGENT">Urgent (also emailed)</option>
          </select>
        </div>
      </div>

      {audience === "ROLES" ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Roles</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {roles.map((r) => (
              <label key={r.key} className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="roleKeys"
                  value={r.key}
                  className={checkboxCls}
                  defaultChecked={initial?.roleKeys.includes(r.key)}
                />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {audience === "DEPARTMENTS" && !deptLocked ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Departments</legend>
          <div className="grid grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-3">
            {departments.map((d) => (
              <label key={d.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="departmentIds"
                  value={d.id}
                  className={checkboxCls}
                  defaultChecked={initial?.departmentIds.includes(d.id)}
                />
                {d.name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {audience === "DEPARTMENTS" && deptLocked ? (
        <input type="hidden" name="departmentIds" value={ownDepartmentId ?? ""} />
      ) : null}

      <details
        className={cn("rounded-lg border px-3 py-2", !compact && "open:pb-3")}
        open={!compact || Boolean(initial)}
      >
        <summary className="cursor-pointer py-1 text-sm font-medium">More options</summary>
        <div className="mt-3 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={field}>
              <Label htmlFor="ann-publish">Publish at (Manila time)</Label>
              <Input
                id="ann-publish"
                name="publishAt"
                type="datetime-local"
                defaultValue={initial?.publishAt}
              />
              <p className="text-xs text-muted-foreground">Leave blank to publish now.</p>
            </div>
            <div className={field}>
              <Label htmlFor="ann-expires">Expires at</Label>
              <Input
                id="ann-expires"
                name="expiresAt"
                type="datetime-local"
                defaultValue={initial?.expiresAt}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="pinned"
                className={checkboxCls}
                defaultChecked={initial?.pinned}
              />{" "}
              Pin to the top
            </label>
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="requiresAcknowledgement"
                className={checkboxCls}
                defaultChecked={initial?.requiresAcknowledgement}
              />
              Require acknowledgement
            </label>
          </div>
          {/* TODO(Stage 5 uploads): attachment field once the Upload storage layer exists. */}
          {canPublishToWebsite ? (
            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <label className="flex min-h-9 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  name="publishToWebsite"
                  className={checkboxCls}
                  checked={toWebsite}
                  onChange={(e) => setToWebsite(e.target.checked)}
                />
                <Globe className="size-4" /> Also show on the website announcement bar
              </label>
              {toWebsite ? (
                <div className={field}>
                  <Label htmlFor="ann-href">Link on the website (optional)</Label>
                  <Input id="ann-href" name="websiteHref" placeholder="/contact or https://…" />
                  <p className="text-xs text-muted-foreground">
                    The title becomes the public banner text on the CPPMI website. Only for public
                    notices.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </details>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          ) : (
            <Send data-icon="inline-start" />
          )}
          {initial ? "Save changes" : "Post announcement"}
        </Button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish to the public website?</DialogTitle>
            <DialogDescription>
              The title will appear in the announcement bar on the CPPMI website for every visitor.
              Only do this for public notices (holiday closures, promos). Internal details must not
              go there.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              onClick={() => {
                confirmed.current = true;
                setConfirmOpen(false);
                formRef.current?.requestSubmit();
              }}
            >
              Yes, publish it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
