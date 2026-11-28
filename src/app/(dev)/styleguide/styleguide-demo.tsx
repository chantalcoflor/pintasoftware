"use client";

import { Info, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { PintaLogo } from "@/components/brand/pinta-logo";
import { StatusBadge } from "@/components/common/status-badge";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatPHP } from "@/lib/money";

const SAMPLE = [
  { no: "202501", name: "Santos, Mario B.", dept: "Operations", status: "REGULAR", net: 888000 },
  {
    no: "202502",
    name: "Dela Cruz, Ana R.",
    dept: "Accounting",
    status: "PROBATIONARY",
    net: 1066466,
  },
  { no: "202503", name: "Reyes, Jose P.", dept: "Production", status: "PENDING", net: 619700 },
  { no: "202504", name: "Garcia, Liza M.", dept: "Admin", status: "DRAFT", net: 0 },
];

const SWATCHES = [
  ["Primary (actions)", "bg-primary", "#fd6600"],
  ["Ink (text)", "bg-ink-900", "#0b2131"],
  ["Ivory (background)", "bg-ivory", "#fbf8f3"],
  ["Teal (info)", "bg-teal-700", "#0b5d5c"],
  ["Success", "bg-success", "approved"],
  ["Warning", "bg-warning", "pending"],
  ["Danger", "bg-danger", "rejected"],
  ["Muted", "bg-muted", "draft"],
] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function StyleguideDemo() {
  return (
    <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <PintaLogo className="h-12" />
          <h1 className="text-3xl font-bold">Design system</h1>
          <p className="max-w-prose text-muted-foreground">
            Pinta&apos;s UI kit: brand orange for primary actions only, ink for text, generous white
            space, sentence-case labels. Use the toggle to check both themes.
          </p>
        </div>
        <ThemeToggle />
      </header>

      <Section title="Colors">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SWATCHES.map(([label, cls, note]) => (
            <div key={label} className="overflow-hidden rounded-xl border bg-card">
              <div className={`h-16 ${cls}`} />
              <div className="p-3 text-sm">
                <div className="font-medium">{label}</div>
                <div className="font-mono text-xs text-muted-foreground">{note}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => toast.success("Leave approved")}>
            <Plus data-icon="inline-start" /> Primary action
          </Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Delete</Button>
          <Button variant="link">Link</Button>
          <Button disabled>Disabled</Button>
          <Button size="lg">Large</Button>
        </div>
      </Section>

      <Section title="Status badges">
        <div className="flex flex-wrap gap-2">
          {[
            "APPROVED",
            "PENDING",
            "REJECTED",
            "DRAFT",
            "REGULAR",
            "PROBATIONARY",
            "COMPUTED",
            "NEW",
          ].map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
          <Badge>Badge</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
        </div>
      </Section>

      <Section title="Form controls">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="sg-login">Email, username or employee no.</Label>
            <Input id="sg-login" placeholder="e.g. 202437" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sg-search">Search</Label>
            <div className="relative">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="sg-search"
                className="pl-8"
                placeholder="Employees, customers, job orders"
              />
            </div>
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="sg-reason">Reason</Label>
            <Textarea id="sg-reason" placeholder="Family event in Batangas" />
          </div>
          <label className="flex items-center gap-3 text-sm">
            <Checkbox defaultChecked /> Remember this device
          </label>
          <label className="flex items-center gap-3 text-sm">
            <Switch defaultChecked /> Email me when my payslip is ready
          </label>
        </div>
      </Section>

      <Section title="Alerts and progress">
        <Alert>
          <Info />
          <AlertTitle>Probation ends in 12 days</AlertTitle>
          <AlertDescription>
            Juan dela Cruz&apos;s month-5 evaluation is due. Probation can&apos;t exceed six months.
          </AlertDescription>
        </Alert>
        <Progress value={62} aria-label="Job progress" />
      </Section>

      <Section title="Card and table">
        <Card>
          <CardHeader>
            <CardTitle>Payroll preview · 2026-06-A</CardTitle>
            <CardDescription>May 26 – Jun 10, 2026 · paid Jun 15, 2026</CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="all">
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="regular">Regular</TabsTrigger>
              </TabsList>
              <TabsContent value="all" className="pt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Net pay</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {SAMPLE.map((r) => (
                      <TableRow key={r.no}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar>
                              <AvatarFallback>{r.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            <div>
                              <div className="font-medium">{r.name}</div>
                              <div className="text-xs text-muted-foreground">{r.no}</div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>{r.dept}</TableCell>
                        <TableCell>
                          <StatusBadge status={r.status} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatPHP(r.net)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TabsContent>
              <TabsContent value="regular" className="pt-4 text-sm text-muted-foreground">
                Filtered view.
              </TabsContent>
            </Tabs>
          </CardContent>
          <CardFooter className="justify-end gap-2">
            <Dialog>
              <DialogTrigger render={<Button variant="outline" />}>Open dialog</DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Approve payroll run?</DialogTitle>
                  <DialogDescription>
                    Payslips will be generated and employees notified. You can still mark it paid
                    later.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                  <DialogClose
                    render={<Button />}
                    onClick={() => toast.success("Payroll approved")}
                  >
                    Approve
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Button>Approve payroll</Button>
          </CardFooter>
        </Card>
      </Section>
    </div>
  );
}
