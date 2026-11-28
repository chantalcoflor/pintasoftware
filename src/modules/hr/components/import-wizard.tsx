"use client";

import { CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import type { PreviewRow } from "../import";
import { commitImportAction, previewImportAction } from "../import-actions";

export function ImportWizard() {
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [result, setResult] = useState<{
    created: number;
    failed: Array<{ name: string; error: string }>;
  } | null>(null);
  const [pending, start] = useTransition();
  const valid = rows?.filter((r) => r.input) ?? [];

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 py-5">
          <form
            className="flex flex-1 flex-wrap items-end gap-3"
            action={(fd) =>
              start(async () => {
                setResult(null);
                const r = await previewImportAction(fd);
                if (!r.ok) {
                  toast.error(r.error);
                  setRows(null);
                } else setRows(r.rows!);
              })
            }
          >
            <div className="min-w-64 flex-1 space-y-1.5">
              <label htmlFor="import-file" className="text-sm font-medium">
                File (.csv or .xlsx)
              </label>
              <Input id="import-file" name="file" type="file" accept=".csv,.xlsx" required />
            </div>
            <Button type="submit" disabled={pending}>
              <FileSpreadsheet data-icon="inline-start" />{" "}
              {pending && !rows ? "Reading…" : "Preview"}
            </Button>
          </form>
          <Button variant="outline" render={<a href="/api/hr/import-template" />}>
            <Download data-icon="inline-start" /> Download template
          </Button>
        </CardContent>
      </Card>

      {result ? (
        <Card>
          <CardContent className="space-y-2 py-5 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-4 text-success" /> {result.created} employee
              {result.created === 1 ? "" : "s"} imported.
            </p>
            {result.failed.map((f) => (
              <p key={f.name} className="flex items-center gap-2 text-danger">
                <XCircle className="size-4" /> {f.name}: {f.error}
              </p>
            ))}
            <Link
              href="/admin/hr/employees"
              className="text-sm font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
            >
              Go to employees
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {rows && !result ? (
        <Card>
          <CardContent className="space-y-4 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                <strong>{valid.length}</strong> ready ·{" "}
                <strong className={rows.length - valid.length ? "text-danger" : ""}>
                  {rows.length - valid.length}
                </strong>{" "}
                with errors
              </p>
              <Button
                disabled={pending || !valid.length}
                onClick={() =>
                  start(async () => {
                    const r = await commitImportAction(valid.map((v) => v.input!));
                    setResult(r);
                    if (r.created) toast.success(`${r.created} imported.`);
                  })
                }
              >
                {pending
                  ? "Importing…"
                  : `Import ${valid.length} employee${valid.length === 1 ? "" : "s"}`}
              </Button>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Row</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Result</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.rowNo}>
                      <TableCell>{r.rowNo}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      <TableCell>
                        {r.errors.length ? (
                          <ul className="space-y-0.5 text-xs text-danger">
                            {r.errors.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-xs font-medium text-success">Ready</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
