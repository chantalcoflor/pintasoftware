"use client";

import { Copy, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
  changeRoleAction,
  cloneRoleAction,
  createUserAction,
  deleteRoleAction,
  handleRequestAction,
  logRequestAction,
  require2faAction,
  revokeDeviceAction,
  rotateWebhookSecretAction,
  saveItSettingAction,
  saveSecretAction,
  setRolePermissionsAction,
  testEmailAction,
  testWebsiteAction,
  userAction,
  type ActionResult,
} from "../actions";

const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
const lbl = "block space-y-1.5 text-sm font-medium";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [secret, setSecret] = useState<string | null>(null);
  return {
    pending,
    router,
    secret,
    clearSecret: () => setSecret(null),
    run: (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
      start(async () => {
        const r = await fn();
        if (r.ok) {
          if (r.message) toast.success(r.message);
          if (r.secret) setSecret(r.secret);
          after?.(r);
          router.refresh();
        } else toast.error(r.error ?? "Something went wrong.");
      }),
  };
}

/** A temporary password or new secret: shown once, with a copy button. */
function OneTime({ value, onClose }: { value: string; onClose: () => void }) {
  return (
    <div role="status" className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <p className="font-medium">Shown once. Copy it now and give it privately; Pinta doesn&apos;t keep it in readable form.</p>
      <div className="flex flex-wrap items-center gap-2">
        <code aria-label="One-time value" className="rounded bg-background px-2 py-1 font-mono break-all">
          {value}
        </code>
        <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(value).then(() => toast.success("Copied"))}>
          <Copy data-icon="inline-start" /> Copy
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

// ── Users ───────────────────────────────────────────────────────────────────

export function NewUserForm({ roles, employees }: { roles: Array<{ key: string; label: string }>; employees: Array<{ id: string; label: string }> }) {
  const { pending, run, secret, clearSecret } = useAct();
  const [key, setKey] = useState(0);
  const [role, setRole] = useState(roles.find((r) => r.key === "APPLICATOR")?.key ?? roles[0]?.key ?? "");
  return (
    <div className="space-y-3">
      {secret ? <OneTime value={secret} onClose={clearSecret} /> : null}
      <form
        key={key}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          run(() => createUserAction(fd), () => setKey((k) => k + 1));
        }}
      >
        <label className={lbl}>
          Full name
          <input name="name" className={field} required />
        </label>
        <label className={lbl}>
          Email
          <input name="email" type="email" className={field} required />
        </label>
        <label className={lbl}>
          Username (optional)
          <input name="username" className={field} />
        </label>
        <label className={lbl}>
          Role
          <select name="roleKey" className={field} value={role} onChange={(e) => setRole(e.target.value)}>
            {roles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Employee record
          <select name="employeeId" className={field} defaultValue="">
            <option value="">None (non-employee account)</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        {role === "ADMIN" ? (
          <label className="flex min-h-11 items-center gap-2 text-sm text-warning">
            <input type="checkbox" name="confirmAdmin" className="size-4" /> I confirm: Admins see payroll, HR and accounting
          </label>
        ) : null}
        <div className="sm:col-span-2 lg:col-span-3">
          <Button type="submit" disabled={pending}>
            Create login
          </Button>
        </div>
      </form>
    </div>
  );
}

export function UserRow({ u, roles, self }: { u: { id: string; name: string; roleKey: string; isActive: boolean; locked: boolean }; roles: Array<{ key: string; label: string }>; self: boolean }) {
  const { pending, run, secret, clearSecret } = useAct();
  return (
    <div className="space-y-2">
      {secret ? <OneTime value={secret} onClose={clearSecret} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`Role for ${u.name}`}
          className={`${field} w-40`}
          value={u.roleKey}
          disabled={pending || self}
          onChange={(e) => {
            const next = e.target.value;
            const admin = next === "ADMIN" || u.roleKey === "ADMIN";
            if (admin && !confirm(`Change ${u.name} ${u.roleKey === "ADMIN" ? "from" : "to"} Admin? Every Admin will be notified.`)) return;
            run(() => changeRoleAction(u.id, next, admin));
          }}
        >
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
        {u.locked ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => userAction(u.id, "unlock"))}>
            Unlock
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={pending} aria-label={`Reset password for ${u.name}`} onClick={() => confirm(`Set a new temporary password for ${u.name}?`) && run(() => userAction(u.id, "reset"))}>
          <KeyRound data-icon="inline-start" /> Reset password
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} aria-label={`Sign out ${u.name} everywhere`} onClick={() => run(() => userAction(u.id, "sessions"))}>
          Sign out everywhere
        </Button>
        {!self ? (
          <Button size="sm" variant="ghost" disabled={pending} aria-label={`${u.isActive ? "Deactivate" : "Reactivate"} ${u.name}`} onClick={() => (u.isActive ? confirm(`Deactivate ${u.name}? They are signed out at once.`) : true) && run(() => userAction(u.id, u.isActive ? "deactivate" : "reactivate"))}>
            {u.isActive ? "Deactivate" : "Reactivate"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function Require2fa({ roles, current }: { roles: Array<{ key: string; label: string }>; current: string[] }) {
  const { pending, run } = useAct();
  const [sel, setSel] = useState(current);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {roles.map((r) => (
        <label key={r.key} className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={sel.includes(r.key)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, r.key] : s.filter((x) => x !== r.key)))} /> {r.label}
        </label>
      ))}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => require2faAction(sel))}>
        Save 2FA rule
      </Button>
    </div>
  );
}

// ── Roles ───────────────────────────────────────────────────────────────────

export function PermissionMatrix({ roleKey, all, current, locked }: { roleKey: string; all: Array<{ key: string; label: string; module: string }>; current: string[]; locked: boolean }) {
  const { pending, run } = useAct();
  const [sel, setSel] = useState(new Set(current));
  const added = [...sel].filter((k) => !current.includes(k));
  const removed = current.filter((k) => !sel.has(k));
  const modules = [...new Set(all.map((p) => p.module))];
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((m) => (
          <fieldset key={m} className="space-y-1 rounded-lg border p-2">
            <legend className="px-1 text-xs font-semibold uppercase text-muted-foreground">{m}</legend>
            {all
              .filter((p) => p.module === m)
              .map((p) => (
                <label key={p.key} className="flex min-h-8 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    disabled={locked}
                    checked={sel.has(p.key)}
                    onChange={(e) =>
                      setSel((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(p.key);
                        else n.delete(p.key);
                        return n;
                      })
                    }
                  />
                  <span>
                    {p.label} <span className="text-xs text-muted-foreground">{p.key}</span>
                  </span>
                </label>
              ))}
          </fieldset>
        ))}
      </div>
      {added.length || removed.length ? (
        <div className="rounded-lg border bg-muted/40 p-3 text-sm" aria-label="Changes to save">
          <p className="font-medium">Changes for {roleKey}:</p>
          {added.map((k) => (
            <p key={k} className="text-success">
              + {k}
            </p>
          ))}
          {removed.map((k) => (
            <p key={k} className="text-danger">
              − {k}
            </p>
          ))}
          <Button className="mt-2" disabled={pending} onClick={() => run(() => setRolePermissionsAction(roleKey, [...sel]))}>
            Save changes
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function CloneRole({ roles }: { roles: Array<{ key: string; label: string }> }) {
  const { pending, run, router } = useAct();
  const [from, setFrom] = useState(roles[0]?.key ?? "");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  return (
    <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <label className={lbl}>
        Copy from
        <select className={field} value={from} onChange={(e) => setFrom(e.target.value)}>
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        New role key
        <input className={field} value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} placeholder="SUPERVISOR" />
      </label>
      <label className={lbl}>
        Label
        <input className={field} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Supervisor" />
      </label>
      <Button disabled={pending || !key || !label} onClick={() => run(() => cloneRoleAction(from, key, label), (r) => r.id && router.push(`/it/roles?role=${r.id}`))}>
        Clone role
      </Button>
    </div>
  );
}

export function DeleteRole({ roleKey }: { roleKey: string }) {
  const { pending, run, router } = useAct();
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => confirm(`Delete the ${roleKey} role?`) && run(() => deleteRoleAction(roleKey), () => router.push("/it/roles"))}>
      Delete role
    </Button>
  );
}

// ── Integrations ────────────────────────────────────────────────────────────

export function SecretRow({ k, source, display }: { k: string; source: "env" | "stored" | "missing"; display: string }) {
  const { pending, run } = useAct();
  const [v, setV] = useState("");
  return (
    <div className="grid items-center gap-2 py-2 sm:grid-cols-[220px_1fr_auto]">
      <span className="text-sm">
        <span className="font-mono text-xs">{k}</span>
        <span className="block text-xs text-muted-foreground">{source === "env" ? "set in the server environment (wins)" : source === "stored" ? `stored encrypted · ${display}` : "not set"}</span>
      </span>
      {source === "env" ? (
        <span className="text-sm text-muted-foreground">{display}</span>
      ) : (
        <input aria-label={`New value for ${k}`} type={/BASE|USER|NUMBER_ID/.test(k) ? "text" : "password"} autoComplete="off" className={field} value={v} onChange={(e) => setV(e.target.value)} placeholder={source === "stored" ? "Enter a new value to rotate" : "Enter value"} />
      )}
      {source !== "env" ? (
        <div className="flex gap-1">
          <Button size="sm" variant="outline" aria-label={`Save ${k}`} disabled={pending || !v} onClick={() => run(() => saveSecretAction(k, v), () => setV(""))}>
            Save
          </Button>
          {source === "stored" ? (
            <Button size="sm" variant="ghost" aria-label={`Clear ${k}`} disabled={pending} onClick={() => confirm(`Clear ${k}?`) && run(() => saveSecretAction(k, ""))}>
              Clear
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function IntegrationTests() {
  const { pending, run, secret, clearSecret } = useAct();
  const [to, setTo] = useState("");
  return (
    <div className="space-y-3">
      {secret ? <OneTime value={secret} onClose={clearSecret} /> : null}
      <div className="flex flex-wrap items-end gap-2">
        <Button variant="outline" disabled={pending} onClick={() => run(() => testWebsiteAction())}>
          Test website connection
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => confirm("Rotate the website webhook secret? Webhooks fail until the website has the new one.") && run(() => rotateWebhookSecretAction())}>
          Rotate webhook secret
        </Button>
        <label className={lbl}>
          Test email to
          <input type="email" className={`${field} w-56`} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Button variant="outline" disabled={pending || !to} onClick={() => run(() => testEmailAction(to))}>
          Send test email
        </Button>
      </div>
    </div>
  );
}

// ── Settings, devices, privacy ──────────────────────────────────────────────

export function ItSetting({ k, label, value, options }: { k: string; label: string; value: string; options: Array<[string, string]> }) {
  const { pending, run } = useAct();
  const htmlId = `it-${k.replace(/\W/g, "-")}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlId} className="text-sm font-medium">
        {label}
      </label>
      <select id={htmlId} className={field} defaultValue={value} disabled={pending} onChange={(e) => run(() => saveItSettingAction(k, e.target.value))}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

export function RevokeDevice({ id, name }: { id: string; name: string }) {
  const { pending, run } = useAct();
  return (
    <Button size="sm" variant="outline" disabled={pending} aria-label={`Revoke ${name}`} onClick={() => confirm(`Revoke ${name}? It stops working as a kiosk at once.`) && run(() => revokeDeviceAction(id))}>
      Revoke
    </Button>
  );
}

export function NewRequestForm({ employees, customers }: { employees: Array<{ id: string; label: string }>; customers: Array<{ id: string; label: string }> }) {
  const { pending, run } = useAct();
  const [type, setType] = useState<"Employee" | "Customer">("Employee");
  const [kind, setKind] = useState("EXPORT");
  const list = type === "Employee" ? employees : customers;
  const [subject, setSubject] = useState(list[0]?.id ?? "");
  const [details, setDetails] = useState("");
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
      <label className={lbl}>
        Request
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="EXPORT">Copy of their data (export)</option>
          <option value="CORRECTION">Correction</option>
          <option value="ANONYMIZE">Erase / anonymize (customers)</option>
        </select>
      </label>
      <label className={lbl}>
        About
        <select
          className={field}
          value={type}
          onChange={(e) => {
            const t = e.target.value as "Employee" | "Customer";
            setType(t);
            setSubject((t === "Employee" ? employees : customers)[0]?.id ?? "");
          }}
        >
          <option value="Employee">An employee</option>
          <option value="Customer">A customer</option>
        </select>
      </label>
      <label className={lbl}>
        Person
        <select className={field} value={subject} onChange={(e) => setSubject(e.target.value)}>
          {list.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Details
        <input className={field} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="How it was received, what to correct" />
      </label>
      <div>
        <Button disabled={pending || !subject} onClick={() => run(() => logRequestAction({ kind, subjectType: type, subjectId: subject, details: details || undefined }), () => setDetails(""))}>
          Log request
        </Button>
      </div>
    </div>
  );
}

export function HandleRequest({ id, kind }: { id: string; kind: string }) {
  const { pending, run } = useAct();
  return (
    <div className="flex gap-2">
      <Button size="sm" disabled={pending} onClick={() => (kind !== "ANONYMIZE" || confirm("Anonymize this customer? Their name, contacts and messages are replaced; orders and invoices stay.")) && run(() => handleRequestAction(id, "RUN"), (r) => r.id && window.open(`/api/files/${r.id}?download`, "_blank"))}>
        {kind === "EXPORT" ? "Create export" : kind === "ANONYMIZE" ? "Anonymize" : "Mark done"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          const note = prompt("Why is it rejected?");
          if (note) run(() => handleRequestAction(id, "REJECT", note));
        }}
      >
        Reject
      </Button>
    </div>
  );
}
