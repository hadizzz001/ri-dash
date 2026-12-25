import { redirect } from "next/navigation";

// "Add Item" was replaced by the Services Menu page ("Add service" in each
// category); this old address leads there. Run on each request, so the
// server answers with a real redirect.
export const dynamic = "force-dynamic";

export default function AddItemMoved() {
  redirect("/service-menu");
}
