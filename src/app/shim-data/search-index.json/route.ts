import { searchIndex } from "@/lib/shim-data";

export const dynamic = "force-static";

export function GET() {
  return Response.json(searchIndex());
}
