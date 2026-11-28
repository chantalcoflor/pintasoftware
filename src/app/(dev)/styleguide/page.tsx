import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { StyleguideDemo } from "./styleguide-demo";

export const metadata: Metadata = { title: "Styleguide" };

/** Development-only showcase of the Pinta UI kit. */
export default function StyleguidePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <StyleguideDemo />;
}
