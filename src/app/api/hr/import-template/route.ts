import { NextResponse } from "next/server";

import { AuthError, requirePermission } from "@/lib/auth/permissions";
import { buildTemplate } from "@/modules/hr/import";

export async function GET() {
  try {
    await requirePermission("hr.manage");
    const buf = await buildTemplate();
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="pinta-employee-import-template.xlsx"',
      },
    });
  } catch (e) {
    if (e instanceof AuthError)
      return NextResponse.json({ error: { code: "forbidden" } }, { status: e.status });
    throw e;
  }
}
