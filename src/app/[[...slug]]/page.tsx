import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RawHtml } from "@/components/RawHtml";
import { PortfolioBanner } from "@/components/PortfolioBanner";
import { keyFromSlug, resolvePage, staticPageKeys } from "@/lib/pages";
import { readSection, templateSections } from "@/lib/sections";
import { renderBody } from "@/lib/shell";

type Props = { params: Promise<{ slug?: string[] }> };

/** Static export (GitHub Pages): one HTML file per captured page, nothing rendered on request. */
export const dynamicParams = false;

export function generateStaticParams() {
  return staticPageKeys().map((key) => ({ slug: key === "index" ? [] : key.split("__") }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = resolvePage(keyFromSlug((await params).slug));
  return r?.own ? { title: { absolute: r.page.title } } : {};
}

/** Every captured template, rendered from the original section markup inside the original <main>. */
export default async function CapturedPage({ params }: Props) {
  const key = keyFromSlug((await params).slug);
  const r = resolvePage(key);
  if (!r || !r.own) notFound();
  const sections = templateSections(r.key).map((s) => readSection(s.file)).join("\n");
  return (
    <>
      <PortfolioBanner />
      <RawHtml html={await renderBody(r.page, `<main ${r.page.mainAttrs}>${sections}</main>`, r.key)} />
    </>
  );
}
