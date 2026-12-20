import { getProduct, products } from "@/lib/products";
import { productPayload } from "@/lib/shim-data";

/** Shopify `/products/<handle>.js` payloads, one static JSON file per product. */
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return products.map((p) => ({ file: `${p.handle}.json` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const handle = decodeURIComponent(file).replace(/\.json$/, "");
  const product = getProduct(handle);
  if (!product) return Response.json({ status: 404, message: "Not Found" }, { status: 404 });
  return Response.json(productPayload(product));
}
