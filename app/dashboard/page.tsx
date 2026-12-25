import { redirect } from "next/navigation";

// "All Items" was replaced by the Services Menu page (the same services and
// prices, edited in one list); this old address leads there. Run on each
// request, so the server answers with a real redirect.
export const dynamic = "force-dynamic";

export default function AllItemsMoved() {
  redirect("/service-menu");
}
