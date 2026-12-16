// The story's public address, the same way articleHref() builds it in apps/web.

export type AddressParts = {
  slug: string;
  category?: { slug: string } | null;
  constituency?: { slug: string; district: { slug: string } } | null;
};

export function articlePath({ slug, category, constituency }: AddressParts): string {
  if (constituency) {
    const district = constituency.district.slug;
    // A constituency with its district's name collapses to one segment.
    return district === constituency.slug
      ? `/telugu-news/${district}/${slug}`
      : `/telugu-news/${district}/${constituency.slug}/${slug}`;
  }
  return category ? `/telugu-news/${category.slug}/${slug}` : `/telugu-news/${slug}`;
}
