import { destinations } from "../../lib/countries";
import { Admin } from "./dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Administration", robots: { index: false, follow: false } };

export default function AdminPage() {
  return <Admin destinations={destinations} />;
}
