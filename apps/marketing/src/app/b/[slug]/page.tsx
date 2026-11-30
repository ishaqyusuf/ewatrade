import {
  PlatformFooter,
  PlatformHeader,
  PlatformStrip,
} from "@/components/platform-catalog/chrome"
import { PlatformIcon } from "@/components/platform-catalog/icons"
import { PlatformProductGrid } from "@/components/platform-catalog/product-card"
import { PlatformCatalogToolbar } from "@/components/platform-catalog/toolbar"
import {
  platformCatalogHref,
  platformOrigin,
  platformWhatsAppUrl,
} from "@/lib/platform-catalog"
import {
  catalogSearch,
  loadPlatformCatalog,
} from "@/lib/platform-catalog-server"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

export const dynamic = "force-dynamic"

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const { slug } = await params
  const state = catalogSearch(await searchParams)
  const result = await loadPlatformCatalog(slug, state)
  if (result.status !== "available")
    return { title: "Business page · ẸwáTrade", robots: { index: false } }
  const { business } = result
  const url = `${platformOrigin(process.env)}/b/${encodeURIComponent(business.slug)}`
  const description =
    business.description?.slice(0, 200) ?? `Products from ${business.name}.`
  return {
    title: `${business.name} · ẸwáTrade`,
    description,
    // Absolute so the canonical matches the shared link, whatever metadataBase is.
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: "ẸwáTrade",
      url,
      title: business.name,
      description,
    },
    // Filtered, sorted and paged views share the one canonical page.
    robots: Object.values(state).some(Boolean) ? { index: false } : undefined,
  }
}

export default async function PlatformBusinessCatalogPage({
  params,
  searchParams,
}: Props) {
  const { slug } = await params
  const state = catalogSearch(await searchParams)
  const { q, after } = state
  const result = await loadPlatformCatalog(slug, state)
  if (result.status === "site") redirect(`https://${result.host}/`)
  if (result.status !== "available") notFound()
  const { business, items, categories } = result
  const pageUrl = `${platformOrigin(process.env)}/b/${encodeURIComponent(business.slug)}`
  const whatsAppUrl = platformWhatsAppUrl({
    phone: business.whatsAppPhone,
    intent: "business",
    businessName: business.name,
    pageUrl,
  })
  // Echo only the state the query accepted (an unknown collection is dropped).
  const listing = {
    q,
    category: result.category,
    availability: state.availability,
    sort: state.sort,
  }
  const hideSoldOut = state.availability === "available"
  const filtered = Boolean(q?.trim() || result.category || hideSoldOut)
  const collectionName = categories.find(
    (entry) => entry.id === result.category,
  )?.name
  const slugHref = (next: Parameters<typeof platformCatalogHref>[1]) =>
    platformCatalogHref(business.slug, next)
  return (
    <>
      <PlatformStrip />
      <PlatformHeader
        business={business}
        shareUrl={pageUrl}
        whatsAppUrl={whatsAppUrl}
      />
      <main className="wrap">
        <section className="hero">
          <h1>{business.name}</h1>
          {business.description ? (
            <p className="lede">{business.description}</p>
          ) : null}
        </section>
        <section className="catalog" aria-labelledby="cat-h">
          <h2 id="cat-h" className="cat-h">
            Products{" "}
            {filtered || result.nextCursor || after ? null : (
              <span className="cat-n">{items.length}</span>
            )}
          </h2>
          <div className="find">
            <form
              className="search"
              action={`/b/${encodeURIComponent(business.slug)}`}
            >
              <PlatformIcon name="search" />
              <label className="sr" htmlFor="pc-q">
                Search products
              </label>
              <input
                id="pc-q"
                type="search"
                name="q"
                defaultValue={q ?? ""}
                placeholder={`Search ${business.name}`}
                autoComplete="off"
                maxLength={120}
              />
              {result.category ? (
                <input type="hidden" name="category" value={result.category} />
              ) : null}
              {hideSoldOut ? (
                <input type="hidden" name="availability" value="available" />
              ) : null}
              {state.sort ? (
                <input type="hidden" name="sort" value={state.sort} />
              ) : null}
            </form>
            {categories.length ? (
              <nav className="chips" aria-label="Collections">
                <Link
                  className="chip"
                  href={slugHref({ ...listing, category: null })}
                  aria-current={!result.category}
                >
                  All
                </Link>
                {categories.map((entry) => (
                  <Link
                    key={entry.id}
                    className="chip"
                    href={slugHref({ ...listing, category: entry.id })}
                    aria-current={result.category === entry.id}
                  >
                    {entry.name}
                  </Link>
                ))}
              </nav>
            ) : null}
          </div>
          {items.length || filtered || state.sort ? (
            <PlatformCatalogToolbar slug={business.slug} state={listing} />
          ) : null}
          {items.length ? (
            <PlatformProductGrid slug={business.slug} items={items} />
          ) : hideSoldOut ? (
            <div className="no-results">
              <h3>
                {q?.trim()
                  ? `No available products match “${q.trim()}”`
                  : `Nothing available in ${collectionName ?? "this list"} right now`}
              </h3>
              <p>Sold-out products are hidden.</p>
              <div className="nr-actions">
                <Link
                  className="btn btn-line"
                  href={slugHref({ ...listing, availability: null })}
                >
                  Show sold-out products
                </Link>
                <Link className="nr-clear" href={slugHref({})}>
                  Clear all
                </Link>
              </div>
            </div>
          ) : (
            <div className="no-results">
              <h3>
                {filtered
                  ? `No products match “${q?.trim() || collectionName || "this collection"}”`
                  : "New products are on the way"}
              </h3>
              <p>
                {filtered
                  ? `Try another word, or ask ${business.name} on WhatsApp.`
                  : `${business.name} is adding products. Check back soon.`}
              </p>
              {filtered ? (
                <Link className="btn btn-line" href={slugHref({})}>
                  Clear search
                </Link>
              ) : null}
            </div>
          )}
          {result.nextCursor || after ? (
            <div className="pager">
              {result.nextCursor ? (
                <Link
                  className="btn btn-line"
                  href={slugHref({ ...listing, after: result.nextCursor })}
                >
                  More products
                </Link>
              ) : null}
              {after ? (
                <Link className="pager-back" href={slugHref(listing)}>
                  Back to the first page
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>
      </main>
      <PlatformFooter business={business} url={pageUrl} />
    </>
  )
}
