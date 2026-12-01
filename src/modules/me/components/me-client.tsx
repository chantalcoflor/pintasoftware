"use client";

import { Bell, BellOff, Download, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import {
  cancelSelfServiceAction,
  decideSelfServiceAction,
  reauthAction,
  removePushSubscriptionAction,
  requestCashAdvanceAction,
  requestCoeAction,
  savePpeCheckAction,
  savePushSubscriptionAction,
  setLocaleAction,
  type MeResult,
} from "../actions";

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const lbl = "block space-y-1.5 text-sm font-medium";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<MeResult>, after?: () => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          if (r.message) toast.success(r.message);
          after?.();
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

// ── Private downloads (payslips, annual summary) ────────────────────────────

/** Downloads a private PDF; if the server asks for re-auth, prompts for the password or PIN first. */
export function PrivateDownload({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  const t = useTranslations("payslips");
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const fetchFile = async () => {
    const res = await fetch(href, { cache: "no-store" });
    if (res.status === 403) return false;
    if (!res.ok) {
      toast.error("Couldn't open the file.");
      return true;
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "payslip.pdf";
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  };

  return (
    <>
      <Button variant="outline" className="min-h-11" aria-label={label} disabled={pending} onClick={() => start(async () => void ((await fetchFile()) || setOpen(true)))}>
        <Download data-icon="inline-start" /> {children}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmBody")}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const r = await reauthAction(secret);
                if (!r.ok) {
                  setError(r.error === "wrong" ? t("wrong") : (r.error ?? t("wrong")));
                  return;
                }
                setSecret("");
                setOpen(false);
                await fetchFile();
              });
            }}
          >
            <label className={lbl}>
              {t("secret")}
              <input type="password" autoComplete="current-password" className={field} value={secret} onChange={(e) => setSecret(e.target.value)} autoFocus />
            </label>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={pending || !secret}>
                {t("confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── Settings: language, push, install ───────────────────────────────────────

export function LanguageSwitch({ current }: { current: string }) {
  const t = useTranslations("settings");
  const { pending, run } = useRun();
  return (
    <div role="radiogroup" aria-label={t("language")} className="flex gap-2">
      {(["en", "fil"] as const).map((l) => (
        <Button key={l} role="radio" aria-checked={current === l} variant={current === l ? "default" : "outline"} className="min-h-11 flex-1" disabled={pending} onClick={() => run(() => setLocaleAction(l))}>
          {l === "en" ? t("english") : t("filipino")}
        </Button>
      ))}
    </div>
  );
}

function b64ToUint8(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

type PushState = "loading" | "unsupported" | "blocked" | "off" | "on";

export function PushToggle({ publicKey }: { publicKey: string }) {
  const t = useTranslations("settings");
  const [state, setState] = useState<PushState>("loading");
  const [pending, start] = useTransition();
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return alive && setState("unsupported");
      if (Notification.permission === "denied") return alive && setState("blocked");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (alive) setState(sub ? "on" : "off");
    })();
    return () => {
      alive = false;
    };
  }, []);

  const turnOn = () =>
    start(async () => {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
      const r = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent);
      if (r.ok) {
        setState("on");
        toast.success(t("pushEnabled"));
      } else toast.error(r.error ?? "Couldn't turn on notifications.");
    });
  const turnOff = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    });

  if (state === "unsupported") return <p className="text-sm text-muted-foreground">{t("pushUnsupported")}</p>;
  if (state === "blocked") return <p className="text-sm text-muted-foreground">{t("pushBlocked")}</p>;
  return state === "on" ? (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm">{t("pushEnabled")}</p>
      <Button variant="outline" className="min-h-11" disabled={pending} onClick={turnOff}>
        <BellOff data-icon="inline-start" /> {t("pushOff")}
      </Button>
    </div>
  ) : (
    <Button className="min-h-11" disabled={pending || state === "loading"} onClick={turnOn}>
      <Bell data-icon="inline-start" /> {t("pushOn")}
    </Button>
  );
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallCard() {
  const t = useTranslations("settings");
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault();
      setEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", on);
    // Reading the environment once after mount (not available during server render)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStandalone(window.matchMedia("(display-mode: standalone)").matches);
    setIos(/iPad|iPhone|iPod/.test(navigator.userAgent));
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  if (standalone) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Smartphone className="size-5 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{t("install")}</p>
        <p className="text-xs text-muted-foreground">{ios ? t("installIos") : t("installHint")}</p>
      </div>
      {evt ? (
        <Button
          className="min-h-11"
          onClick={async () => {
            await evt.prompt();
            setEvt(null);
          }}
        >
          {t("installButton")}
        </Button>
      ) : null}
    </div>
  );
}

// ── Safety gear check ───────────────────────────────────────────────────────

export function PpeChecklist({ jobId, items, done }: { jobId: string; items: string[]; done: string[] }) {
  const t = useTranslations("ppe");
  const th = useTranslations("home");
  const { pending, run } = useRun();
  const [sel, setSel] = useState(new Set(done));
  const [missing, setMissing] = useState(false);
  const all = items.every((i) => sel.has(i));
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">{th("ppeTitle")}</legend>
      <p className="text-xs text-muted-foreground">{th("ppeHint")}</p>
      <div className="grid gap-1 sm:grid-cols-2">
        {items.map((i) => (
          <label key={i} className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-5 accent-[#fd6600]"
              checked={sel.has(i)}
              onChange={(e) =>
                setSel((s) => {
                  const n = new Set(s);
                  if (e.target.checked) n.add(i);
                  else n.delete(i);
                  return n;
                })
              }
            />
            {t(i)}
          </label>
        ))}
      </div>
      {missing && !all ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {th("ppeAll")}
        </p>
      ) : null}
      <Button
        className="min-h-11 w-full sm:w-auto"
        disabled={pending}
        onClick={() => {
          setMissing(!all);
          if (all) run(() => savePpeCheckAction(jobId, [...sel]), () => toast.success(th("ppeSaved")));
        }}
      >
        {th("ppeSave")}
      </Button>
    </fieldset>
  );
}

// ── Requests ────────────────────────────────────────────────────────────────

export function CoeForm() {
  const t = useTranslations("requests");
  const { pending, run } = useRun();
  const [purpose, setPurpose] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => requestCoeAction(purpose), () => setPurpose(""));
      }}
    >
      <label className={lbl}>
        {t("coePurpose")}
        <input className={field} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Bank loan, visa, new job…" required minLength={3} maxLength={200} />
      </label>
      <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={pending}>
        {t("coeSend")}
      </Button>
    </form>
  );
}

export function CashAdvanceForm() {
  const t = useTranslations("requests");
  const { pending, run } = useRun();
  const [v, setV] = useState({ amount: "", instalments: "2", reason: "" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => requestCashAdvanceAction(v), () => setV({ amount: "", instalments: "2", reason: "" }));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={lbl}>
          {t("cashAmount")}
          <input className={field} inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required />
        </label>
        <label className={lbl}>
          {t("cashInstalments")}
          <select className={field} value={v.instalments} onChange={(e) => setV({ ...v, instalments: e.target.value })}>
            {[1, 2, 3, 4, 6, 8, 10, 12].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={lbl}>
        {t("cashReason")}
        <input className={field} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} required minLength={3} maxLength={300} />
      </label>
      <p className="text-xs text-muted-foreground">{t("cashNote")}</p>
      <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={pending}>
        {t("cashSend")}
      </Button>
    </form>
  );
}

export function CancelRequest({ id }: { id: string }) {
  const t = useTranslations("requests");
  const { pending, run } = useRun();
  return (
    <Button size="sm" variant="ghost" className="min-h-11" disabled={pending} onClick={() => run(() => cancelSelfServiceAction(id))}>
      {t("cancelRequest")}
    </Button>
  );
}

/** HR side (Admin): approve or reject a COE or cash advance request. */
export function DecideSelfService({ id, label }: { id: string; label: string }) {
  const { pending, run } = useRun();
  return (
    <div className="flex gap-2">
      <Button size="sm" disabled={pending} aria-label={`Approve ${label}`} onClick={() => run(() => decideSelfServiceAction(id, true))}>
        Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Reject ${label}`}
        onClick={() => {
          const note = prompt("Why isn't it approved?");
          if (note) run(() => decideSelfServiceAction(id, false, note));
        }}
      >
        Reject
      </Button>
    </div>
  );
}
