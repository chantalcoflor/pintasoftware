import { redirect } from "next/navigation";

export default function Root() {
  redirect(process.env.NODE_ENV === "production" ? "/login" : "/styleguide");
}
