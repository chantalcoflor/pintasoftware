"use client";

import { ArrowLeft, BellOff, CornerUpLeft, Paperclip, Pencil, Pin, Plus, Search, Send, Smile, Trash2, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { createGroupAction, deleteAction, editAction, manageGroupAction, muteAction, olderAction, pinAction, pollAction, reactAction, searchAction, sendAction, startDmAction, uploadAction, type MessageView } from "../actions";
import { REACTIONS, seenBy, SHAREABLE, type ShareType } from "../logic";

export interface ChatListItem {
  id: string;
  kind: "DM" | "GROUP" | "DEPARTMENT" | "COMPANY";
  name: string;
  lastAt: string;
  lastText: string;
  unread: number;
  muted: boolean;
  members: number;
}
export interface Person {
  id: string;
  name: string;
  username: string;
  department: string | null;
}
export interface OpenChat {
  id: string;
  kind: ChatListItem["kind"];
  name: string;
  description: string | null;
  myRole: string;
  muted: boolean;
  members: Array<{ userId: string; name: string; username: string; lastReadAt: string | null; role: string }>;
  pinned: Array<{ id: string; body: string; senderName: string }>;
  messages: MessageView[];
  hasMore: boolean;
}

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const time = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit", month: "short", day: "numeric" });
const KIND_LABEL: Record<ChatListItem["kind"], string> = { DM: "Direct", GROUP: "Group", DEPARTMENT: "Department", COMPANY: "Everyone" };

/** Highlights @mentions; keeps line breaks; links http(s) URLs. */
function Body({ text }: { text: string }) {
  const parts = text.split(/(@[a-z0-9._-]+|https?:\/\/\S+)/gi);
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      {parts.map((p, i) =>
        /^@/.test(p) ? (
          <span key={i} className="rounded bg-[#e6f5f4] px-0.5 font-medium text-[#0b5d5c] dark:bg-[#0b5d5c]/40 dark:text-[#bfe7e4]">
            {p}
          </span>
        ) : /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </p>
  );
}

export function ChatApp({ chats, open, people, meId }: { chats: ChatListItem[]; open: OpenChat | null; people: Person[]; meId: string }) {
  const router = useRouter();
  const [newOpen, setNewOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchAction>>["data"] | null>(null);
  const [, start] = useTransition();
  const list = chats.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="grid h-[calc(100dvh-9.5rem)] min-h-[480px] overflow-hidden rounded-xl border bg-card md:grid-cols-[320px_1fr]">
      <aside className={cn("flex min-h-0 flex-col border-r", open && "hidden md:flex")} aria-label="Conversations">
        <div className="flex items-center gap-2 border-b p-3">
          <label className="relative flex-1">
            <span className="sr-only">Search chats and messages</span>
            <Search className="absolute top-3 left-3 size-4 text-muted-foreground" aria-hidden />
            <input
              className={`${field} pl-9`}
              placeholder="Search chats and messages"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setResults(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && q.trim().length >= 2) start(async () => setResults((await searchAction(q)).data ?? []));
              }}
            />
          </label>
          <Button size="icon" className="size-11" aria-label="New conversation" onClick={() => setNewOpen(true)}>
            <Plus />
          </Button>
        </div>
        {results ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <p className="px-3 pt-2 text-xs text-muted-foreground">
              {results.length} message(s) found ·{" "}
              <button type="button" className="underline" onClick={() => setResults(null)}>
                back to chats
              </button>
            </p>
            <ul>
              {results.map((r) => (
                <li key={r.id}>
                  <Link href={`/chat?c=${r.chatId}`} className="block border-b px-3 py-2 text-sm hover:bg-muted/60">
                    <span className="text-xs text-muted-foreground">
                      {r.where} · {r.who} · {time(r.at)}
                    </span>
                    <span className="line-clamp-2 block">{r.body}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {list.map((c) => (
              <li key={c.id}>
                <Link href={`/chat?c=${c.id}`} aria-current={open?.id === c.id ? "page" : undefined} className={cn("flex min-h-16 items-start gap-3 border-b px-3 py-2.5 hover:bg-muted/60", open?.id === c.id && "bg-muted")}>
                  <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold", c.kind === "DM" ? "bg-[#0b2131] text-white" : "bg-[#e6f5f4] text-[#0b5d5c]")} aria-hidden>
                    {c.kind === "DM" ? c.name.slice(0, 2).toUpperCase() : c.kind === "COMPANY" ? "★" : "#"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.name}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{c.lastText ? time(c.lastAt) : ""}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-muted-foreground">{c.lastText || KIND_LABEL[c.kind]}</span>
                      {c.muted ? <BellOff className="size-3.5 shrink-0 text-muted-foreground" aria-label="Muted" /> : null}
                      {c.unread ? (
                        <span className="shrink-0 rounded-full bg-[#fd6600] px-1.5 text-[11px] font-semibold text-[#0b2131]" aria-label={`${c.unread} unread`}>
                          {c.unread}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className={cn("flex min-h-0 flex-col", !open && "hidden md:flex")}>
        {open ? <Thread key={open.id} chat={open} people={people} meId={meId} /> : <p className="m-auto p-6 text-center text-sm text-muted-foreground">Pick a conversation, or start one with +.</p>}
      </section>
      <NewChatDialog open={newOpen} onOpenChange={setNewOpen} people={people.filter((p) => p.id !== meId)} onDone={(chatId) => router.push(`/chat?c=${chatId}`)} />
    </div>
  );
}

function NewChatDialog({ open, onOpenChange, people, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; people: Person[]; onDone: (chatId: string) => void }) {
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const shown = people.filter((p) => `${p.name} ${p.username} ${p.department ?? ""}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);
  const create = () =>
    start(async () => {
      const r = picked.length === 1 && !name.trim() ? await startDmAction(picked[0]!) : await createGroupAction(name || "New group", picked);
      if (!r.ok) return void toast.error(r.error);
      onOpenChange(false);
      setPicked([]);
      setName("");
      onDone(r.data!);
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New conversation</DialogTitle>
          <DialogDescription>Pick one person for a direct message, or several and a name for a group.</DialogDescription>
        </DialogHeader>
        <input aria-label="Find people" className={field} placeholder="Name, username or department" value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus />
        <ul className="max-h-64 overflow-y-auto rounded-lg border" aria-label="People">
          {shown.map((p) => (
            <li key={p.id}>
              <label className="flex min-h-11 items-center gap-3 border-b px-3 text-sm last:border-b-0">
                <input type="checkbox" className="size-4" checked={picked.includes(p.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((y) => y !== p.id)))} />
                <span>
                  {p.name} <span className="text-xs text-muted-foreground">@{p.username}{p.department ? ` · ${p.department}` : ""}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {picked.length > 1 ? <input aria-label="Group name" className={field} placeholder="Group name, e.g. Naic warehouse job" value={name} onChange={(e) => setName(e.target.value)} /> : null}
        <Button className="min-h-11" disabled={pending || !picked.length || (picked.length > 1 && name.trim().length < 2)} onClick={create}>
          {picked.length > 1 ? "Create group" : "Message"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function Thread({ chat, people, meId }: { chat: OpenChat; people: Person[]; meId: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<MessageView[]>(chat.messages);
  const [members, setMembers] = useState(chat.members);
  const [hasMore, setHasMore] = useState(chat.hasMore);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [editing, setEditing] = useState<MessageView | null>(null);
  const [files, setFiles] = useState<Array<{ uploadId: string; name: string; mimeType: string }>>([]);
  const [settings, setSettings] = useState(false);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  const since = useRef<string | null>(null);
  // "now" for the 24-hour edit window; refreshed with each poll
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    since.current = messages.reduce<string | null>((a, m) => (!a || m.updatedAt > a ? m.updatedAt : a), since.current);
  }, [messages]);

  const merge = useCallback((incoming: MessageView[]) => {
    setMessages((cur) => {
      const map = new Map(cur.map((m) => [m.id, m]));
      for (const m of incoming) map.set(m.id, m);
      return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
  }, []);

  const poll = useCallback(async () => {
    const r = await pollAction(chat.id, since.current);
    setNow(Date.now());
    if (r.ok && r.data) {
      if (r.data.messages.length) merge(r.data.messages);
      setMembers((ms) => ms.map((m) => ({ ...m, lastReadAt: r.data!.seen.find((s) => s.userId === m.userId)?.lastReadAt ?? m.lastReadAt })));
    }
  }, [chat.id, merge]);

  // New messages every 4 seconds while the chat is on screen
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, 4000);
    return () => clearInterval(t);
  }, [poll]);
  const last = messages.at(-1)?.id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [last]);

  const mentionPrefix = /@([a-z0-9._-]*)$/i.exec(body)?.[1];
  const suggestions = mentionPrefix !== undefined ? members.filter((m) => m.userId !== meId && m.username.toLowerCase().startsWith(mentionPrefix.toLowerCase())).slice(0, 5) : [];

  const send = () =>
    start(async () => {
      if (editing) {
        const r = await editAction(editing.id, body);
        if (!r.ok) return void toast.error(r.error);
        setEditing(null);
        setBody("");
        return void (await poll());
      }
      const r = await sendAction(chat.id, { body, replyToId: replyTo?.id ?? null, attachments: files });
      if (!r.ok) return void toast.error(r.error);
      setBody("");
      setReplyTo(null);
      setFiles([]);
      await poll();
      router.refresh();
    });

  const seenLast = useMemo(() => {
    const mine = [...messages].reverse().find((m) => m.mine && !m.deletedAt);
    return mine ? seenBy({ createdAt: new Date(mine.createdAt), senderId: meId }, members.map((m) => ({ userId: m.userId, name: m.name.split(" ")[0]!, lastReadAt: m.lastReadAt ? new Date(m.lastReadAt) : null }))) : [];
  }, [messages, members, meId]);

  return (
    <>
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <Link href="/chat" className="flex size-11 items-center justify-center rounded-lg md:hidden" aria-label="Back to conversations">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{chat.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {chat.kind === "DM" ? "Direct message" : `${KIND_LABEL[chat.kind]} · ${members.length} people`}
            {chat.description ? ` · ${chat.description}` : ""}
          </p>
        </div>
        <MuteMenu chatId={chat.id} muted={chat.muted} />
        {chat.kind !== "DM" ? (
          <Button variant="ghost" size="icon" className="size-11" aria-label="People and settings" onClick={() => setSettings(true)}>
            <Users />
          </Button>
        ) : null}
      </header>
      {chat.pinned.length ? (
        <div className="border-b bg-muted/40 px-3 py-1.5 text-xs" aria-label="Pinned messages">
          <Pin className="mr-1 inline size-3.5" aria-hidden />
          {chat.pinned.map((p) => `${p.senderName}: ${p.body.slice(0, 60)}`).join("  ·  ")}
        </div>
      ) : null}
      <ol className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-label="Messages" aria-live="polite">
        {hasMore ? (
          <li className="text-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                start(async () => {
                  const r = await olderAction(chat.id, messages[0]!.id);
                  if (r.ok && r.data) {
                    merge(r.data.messages);
                    setHasMore(r.data.hasMore);
                  }
                })
              }
            >
              Older messages
            </Button>
          </li>
        ) : null}
        {messages.map((m) => (
          <MessageRow key={m.id} m={m} meId={meId} now={now} onReply={() => setReplyTo(m)} onEdit={() => {
            setEditing(m);
            setBody(m.body);
          }} onChanged={poll} />
        ))}
        {seenLast.length ? <li className="text-right text-[11px] text-muted-foreground">Seen by {seenLast.join(", ")}</li> : null}
        <div ref={endRef} />
      </ol>
      <form
        className="space-y-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {replyTo || editing ? (
          <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-1.5 text-xs">
            <span className="truncate">{editing ? "Editing your message" : `Replying to ${replyTo!.senderName ?? "Pinta"}: ${replyTo!.body.slice(0, 80)}`}</span>
            <button type="button" aria-label="Cancel" className="p-1" onClick={() => {
              setReplyTo(null);
              setEditing(null);
              setBody("");
            }}>
              <X className="size-4" />
            </button>
          </div>
        ) : null}
        {files.length ? (
          <ul className="flex flex-wrap gap-2 text-xs">
            {files.map((f) => (
              <li key={f.uploadId} className="rounded-full bg-muted px-2 py-1">
                {f.name}
              </li>
            ))}
          </ul>
        ) : null}
        {suggestions.length ? (
          <ul className="flex flex-wrap gap-1" aria-label="Mention someone">
            {suggestions.map((s) => (
              <li key={s.userId}>
                <button type="button" className="min-h-9 rounded-full border px-3 text-xs hover:bg-muted" onClick={() => setBody((b) => b.replace(/@([a-z0-9._-]*)$/i, `@${s.username} `))}>
                  @{s.username} · {s.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-end gap-2">
          {!editing ? (
            <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-muted" aria-label="Attach a file">
              <Paperclip className="size-5" />
              <input
                type="file"
                className="sr-only"
                accept="image/*,application/pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const fd = new FormData();
                  fd.set("file", f);
                  start(async () => {
                    const r = await uploadAction(chat.id, fd);
                    if (r.ok && r.data) setFiles((x) => [...x, r.data!]);
                    else toast.error(r.error ?? "Couldn't attach the file.");
                  });
                }}
              />
            </label>
          ) : null}
          <textarea
            aria-label="Message"
            className="max-h-40 min-h-11 flex-1 resize-y rounded-lg border border-input bg-transparent px-3 py-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            rows={1}
            placeholder={chat.kind === "DM" ? "Message" : "Message · @name to mention · @everyone"}
            value={body}
            maxLength={4000}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Button type="submit" size="icon" className="size-11" disabled={pending || (!body.trim() && !files.length)} aria-label={editing ? "Save" : "Send"}>
            <Send />
          </Button>
        </div>
      </form>
      {chat.kind !== "DM" ? <GroupSettings open={settings} onOpenChange={setSettings} chat={chat} members={members} people={people} meId={meId} /> : null}
    </>
  );
}

function MessageRow({ m, meId, now, onReply, onEdit, onChanged }: { m: MessageView; meId: string; now: number; onReply: () => void; onEdit: () => void; onChanged: () => Promise<void> }) {
  const [picker, setPicker] = useState(false);
  const [, start] = useTransition();
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      await onChanged();
    });
  if (!m.senderId) return <li className="text-center text-xs text-muted-foreground">{m.body}</li>;
  const editable = m.mine && !m.deletedAt && now - new Date(m.createdAt).getTime() <= 24 * 3600_000;
  const mentionsMe = m.mentions.includes(meId);
  return (
    <li className={cn("group flex flex-col", m.mine ? "items-end" : "items-start")}>
      <div className={cn("max-w-[85%] rounded-2xl px-3 py-2", m.mine ? "bg-[#0b2131] text-white" : "bg-muted", mentionsMe && "ring-2 ring-[#fd6600]")}>
        {!m.mine ? <p className="text-xs font-semibold">{m.senderName}</p> : null}
        {m.replyTo ? (
          <p className={cn("mb-1 border-l-2 pl-2 text-xs", m.mine ? "border-white/40 text-white/80" : "border-foreground/30 text-muted-foreground")}>
            {m.replyTo.senderName}: {m.replyTo.body.slice(0, 100)}
          </p>
        ) : null}
        {m.deletedAt ? (
          <p className="text-sm italic opacity-70">Message deleted</p>
        ) : (
          <>
            {m.body ? <Body text={m.body} /> : null}
            {m.shared ? (
              <Link href={SHAREABLE[m.shared.type as ShareType]?.href(m.shared.id) ?? "#"} className={cn("mt-1 block rounded-lg border px-2 py-1.5 text-xs", m.mine ? "border-white/30" : "bg-card")}>
                <span className="font-semibold">{SHAREABLE[m.shared.type as ShareType]?.label ?? "Record"}</span> · {m.shared.label}
              </Link>
            ) : null}
            {m.attachments.map((a) =>
              a.mimeType.startsWith("image/") ? (
                <a key={a.uploadId} href={`/api/files/${a.uploadId}`} target="_blank" rel="noreferrer" className="mt-1 block">
                  {/* eslint-disable-next-line @next/next/no-img-element -- permission-checked file route */}
                  <img src={`/api/files/${a.uploadId}`} alt={a.name} className="max-h-48 rounded-lg" loading="lazy" />
                </a>
              ) : (
                <a key={a.uploadId} href={`/api/files/${a.uploadId}?download`} className="mt-1 block text-xs underline underline-offset-2">
                  📎 {a.name}
                </a>
              ),
            )}
          </>
        )}
        <p className={cn("mt-0.5 text-[10px]", m.mine ? "text-white/70" : "text-muted-foreground")}>
          {time(m.createdAt)}
          {m.editedAt && !m.deletedAt ? " · edited" : ""}
          {m.pinnedAt ? " · pinned" : ""}
        </p>
      </div>
      {m.reactions.length ? (
        <div className="mt-0.5 flex gap-1">
          {m.reactions.map((r) => (
            <button key={r.emoji} type="button" className={cn("min-h-7 rounded-full border px-1.5 text-xs", r.mine && "border-[#fd6600] bg-[#fd6600]/10")} aria-label={`${r.emoji} ${r.count}, ${r.mine ? "remove yours" : "add yours"}`} onClick={() => act(() => reactAction(m.id, r.emoji))}>
              {r.emoji} {r.count}
            </button>
          ))}
        </div>
      ) : null}
      {!m.deletedAt ? (
        <div className="mt-0.5 flex gap-0.5 opacity-100 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
          <button type="button" className="rounded p-1.5 hover:bg-muted" aria-label="Reply" onClick={onReply}>
            <CornerUpLeft className="size-4" />
          </button>
          <button type="button" className="rounded p-1.5 hover:bg-muted" aria-label="React" onClick={() => setPicker((x) => !x)}>
            <Smile className="size-4" />
          </button>
          <button type="button" className="rounded p-1.5 hover:bg-muted" aria-label={m.pinnedAt ? "Unpin" : "Pin"} onClick={() => act(() => pinAction(m.id))}>
            <Pin className="size-4" />
          </button>
          {editable ? (
            <>
              <button type="button" className="rounded p-1.5 hover:bg-muted" aria-label="Edit" onClick={onEdit}>
                <Pencil className="size-4" />
              </button>
              <button type="button" className="rounded p-1.5 hover:bg-muted" aria-label="Delete" onClick={() => confirm("Delete this message for everyone?") && act(() => deleteAction(m.id))}>
                <Trash2 className="size-4" />
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {picker ? (
        <div className="mt-1 flex gap-1 rounded-full border bg-card px-2 py-1 shadow-sm" role="group" aria-label="Reactions">
          {REACTIONS.map((e) => (
            <button key={e} type="button" className="min-h-9 min-w-9 rounded-full text-lg hover:bg-muted" aria-label={`React ${e}`} onClick={() => {
              setPicker(false);
              act(() => reactAction(m.id, e));
            }}>
              {e}
            </button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function MuteMenu({ chatId, muted }: { chatId: string; muted: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Notifications for this chat"
      className="h-11 rounded-lg border border-input bg-transparent px-2 text-xs"
      value={muted ? "muted" : "on"}
      disabled={pending}
      onChange={(e) => {
        const v = e.target.value;
        start(async () => {
          const r = await muteAction(chatId, v === "on" ? null : Number(v));
          if (!r.ok) toast.error(r.error);
          else toast.success(v === "on" ? "Notifications on." : "Muted. Mentions still reach you.");
          router.refresh();
        });
      }}
    >
      <option value="on">Notify me</option>
      <option value="8">Mute 8 hours</option>
      <option value="168">Mute 1 week</option>
      <option value="0">Mute always</option>
      {muted ? <option value="muted">Muted</option> : null}
    </select>
  );
}

function GroupSettings({ open, onOpenChange, chat, members, people, meId }: { open: boolean; onOpenChange: (v: boolean) => void; chat: OpenChat; members: OpenChat["members"]; people: Person[]; meId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(chat.name);
  const [add, setAdd] = useState("");
  const owner = chat.kind === "GROUP" && chat.myRole === "OWNER";
  const run = (change: Parameters<typeof manageGroupAction>[1], after?: () => void) =>
    start(async () => {
      const r = await manageGroupAction(chat.id, change);
      if (!r.ok) return void toast.error(r.error);
      after?.();
      router.refresh();
    });
  const notIn = people.filter((p) => !members.some((m) => m.userId === p.id));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{chat.name}</DialogTitle>
          <DialogDescription>{chat.kind === "GROUP" ? "Group chat" : chat.kind === "DEPARTMENT" ? "Department channel: members follow HR's records." : "Everyone at the company."}</DialogDescription>
        </DialogHeader>
        {owner ? (
          <div className="flex gap-2">
            <input aria-label="Group name" className={field} value={name} onChange={(e) => setName(e.target.value)} />
            <Button variant="outline" className="min-h-11" disabled={pending || name.trim() === chat.name} onClick={() => run({ rename: name })}>
              Rename
            </Button>
          </div>
        ) : null}
        <ul className="max-h-56 overflow-y-auto text-sm" aria-label="Members">
          {members.map((m) => (
            <li key={m.userId} className="flex min-h-10 items-center justify-between gap-2 border-b">
              <span>
                {m.name} <span className="text-xs text-muted-foreground">@{m.username}{m.role === "OWNER" ? " · owner" : ""}</span>
              </span>
              {owner && m.userId !== meId ? (
                <Button size="sm" variant="ghost" aria-label={`Remove ${m.name}`} onClick={() => run({ remove: [m.userId] })}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {owner ? (
          <div className="flex gap-2">
            <select aria-label="Add someone" className={field} value={add} onChange={(e) => setAdd(e.target.value)}>
              <option value="">Add someone…</option>
              {notIn.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Button variant="outline" className="min-h-11" disabled={pending || !add} onClick={() => run({ add: [add] }, () => setAdd(""))}>
              Add
            </Button>
          </div>
        ) : null}
        {chat.kind === "GROUP" ? (
          <Button variant="ghost" className="min-h-11 text-danger" disabled={pending} onClick={() => confirm("Leave this group?") && run({ leave: true }, () => router.push("/chat"))}>
            Leave group
          </Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
