"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

import { Input } from "@/components/ui/input";

/** Password field with show/hide toggle and a Caps Lock warning. */
export function PasswordInput(props: React.ComponentProps<typeof Input>) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) =>
    setCaps(e.getModifierState("CapsLock"));
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Input
          {...props}
          type={show ? "text" : "password"}
          className="h-11 pr-11"
          onKeyDown={onKey}
          onKeyUp={onKey}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute top-0 right-0 grid size-11 place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {caps ? <p className="text-xs font-medium text-warning">Caps Lock is on.</p> : null}
    </div>
  );
}
