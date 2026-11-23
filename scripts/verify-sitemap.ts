import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blogPosts, blogSlugRedirects, getCanonicalToolPaths, getToolPath, tools } from '../artifacts/api-server/src/lib/content';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const generatedPath = path.join(repositoryRoot, 'artifacts/pdf-tools/dist/public/sitemap.xml');
const deployedPath = path.join(repositoryRoot, 'public/sitemap.xml');
const requiredUrls = [
  'https://pdfkira.com/',
  'https://pdfkira.com/tools',
  'https://pdfkira.com/blog',
  'https://pdfkira.com/about',
  'https://pdfkira.com/contact',
  'https://pdfkira.com/privacy',
  'https://pdfkira.com/ai-jobs',
];
const canonicalToolPaths = getCanonicalToolPaths();

function decodeHtml(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    if (code[0] === '#') {
      const numeric = code[1].toLowerCase() === 'x'
        ? Number.parseInt(code.slice(2), 16)
        : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : entity;
    }

    return {
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
    }[code.toLowerCase()] ?? entity;
  });
}

function getMetaContent(html: string, attribute: 'name' | 'property', name: string) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html.match(new RegExp(`<meta\\s+${attribute}="${escapedName}"\\s+content="([^"]*)"`, 'i'))?.[1];
}

function hasFaqQuestions(content: string) {
  const heading = /^#{1,2}\s+Frequently Asked Questions\s*$/im.exec(content);
  if (!heading || heading.index === undefined) return 0;
  const start = heading.index + heading[0].length;
  const remaining = content.slice(start);
  const nextSection = remaining.search(/^#{1,2}\s+/m);
  const section = nextSection < 0 ? remaining : remaining.slice(0, nextSection);
  return [...section.matchAll(/^#{3,6}\s+.+$/gm)].length;
}

function verifyBlogPages(outDir: string, sitemapUrls: string[]) {
  const blogUrls = sitemapUrls.filter((url) => new URL(url).pathname.startsWith('/blog/'));
  if (blogUrls.length !== blogPosts.length) {
    throw new Error(`Expected ${blogPosts.length} blog URLs in sitemap, found ${blogUrls.length}.`);
  }

  const knownSlugs = new Set(blogPosts.map((post) => post.slug));
  const oldSlugs = new Set(Object.keys(blogSlugRedirects));
  for (const post of blogPosts) {
    if (/^\d{4}-\d{2}-\d{2}-/.test(post.slug)) {
      throw new Error(`Blog slug still starts with a date: ${post.slug}`);
    }
    const slugWords = post.slug.split('-');
    if (slugWords.length < 3 || slugWords.length > 6) {
      throw new Error(`Blog slug must contain 3-6 words: ${post.slug}`);
    }
  }
  for (const [oldSlug, newSlug] of Object.entries(blogSlugRedirects)) {
    if (!knownSlugs.has(newSlug) || oldSlugs.has(newSlug)) {
      throw new Error(`Legacy blog slug "${oldSlug}" does not map directly to a current slug.`);
    }
    const oldUrl = `https://pdfkira.com/blog/${encodeURIComponent(oldSlug)}`;
    if (sitemapUrls.includes(oldUrl)) {
      throw new Error(`Legacy blog URL must not appear in the sitemap: ${oldUrl}`);
    }
  }
  if ([...oldSlugs].filter((slug) => /^\d{4}-\d{2}-\d{2}-/.test(slug)).length !== blogPosts.length) {
    throw new Error(`Expected a redirect mapping for all ${blogPosts.length} old dated blog slugs.`);
  }

  const inboundCounts = new Map(blogPosts.map((post) => [post.slug, 0]));
  for (const post of blogPosts) {
    const liveToolLinks = new Set(
      [...post.content.matchAll(/\(tool:([^)]+)\)/g)].map(([, toolSlug]) => toolSlug),
    );
    if (post.relatedToolSlug) liveToolLinks.add(post.relatedToolSlug);
    if (liveToolLinks.size < 2) {
      throw new Error(`Live blog content has fewer than 2 distinct tool links: ${post.slug}`);
    }

    const relatedSlugs = post.relatedSlugs ?? [];
    if (relatedSlugs.length !== 3) {
      throw new Error(`Expected exactly 3 related blog slugs for "${post.slug}", found ${relatedSlugs.length}.`);
    }
    if (new Set(relatedSlugs).size !== relatedSlugs.length) {
      throw new Error(`Duplicate related blog slug for "${post.slug}".`);
    }
    if (relatedSlugs.includes(post.slug)) {
      throw new Error(`A blog post cannot link to itself in Related guides: "${post.slug}".`);
    }
    for (const relatedSlug of relatedSlugs) {
      if (!knownSlugs.has(relatedSlug)) {
        throw new Error(`Unknown related blog slug "${relatedSlug}" on "${post.slug}".`);
      }
      inboundCounts.set(relatedSlug, (inboundCounts.get(relatedSlug) ?? 0) + 1);
    }
  }

  for (const [slug, inboundCount] of inboundCounts) {
    if (inboundCount < 2) {
      throw new Error(`Blog post "${slug}" has fewer than 2 inbound related-guide links (${inboundCount}).`);
    }
  }

  for (const post of blogPosts) {
    const wordCount = post.content.trim().split(/\s+/).filter(Boolean).length;
    if (wordCount < 600) {
      throw new Error(`Blog post must contain at least 600 words (${wordCount}): ${post.slug}`);
    }
    if (!/^##[ \t]+Conclusion[ \t]*$/im.test(post.content)) {
      throw new Error(`Blog post is missing a Conclusion H2: ${post.slug}`);
    }

    const url = `https://pdfkira.com/blog/${encodeURIComponent(post.slug)}`;
    if (!blogUrls.includes(url)) {
      throw new Error(`Blog post is missing from sitemap: ${url}`);
    }

    const htmlPath = path.join(outDir, 'blog', post.slug, 'index.html');
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`Blog sitemap URL has no generated HTML: ${url}`);
    }

    const html = fs.readFileSync(htmlPath, 'utf8');
    const anchors = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/gi)]
      .map(([, href]) => new URL(decodeHtml(href), 'https://pdfkira.com').pathname);
    const blogLinks = new Set(anchors.filter((pathname) => pathname.startsWith('/blog/') && pathname !== `/blog/${post.slug}`));
    const toolLinks = new Set(anchors.filter((pathname) => pathname.startsWith('/tools/')));
    if (blogLinks.size < 3) {
      throw new Error(`Blog page has fewer than 3 distinct internal blog links: ${url}`);
    }
    if (toolLinks.size < 2) {
      throw new Error(`Blog page has fewer than 2 distinct tool links: ${url}`);
    }

    const relatedSection = html.match(/<section\b[^>]*aria-labelledby="related-guides-heading"[^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? '';
    const relatedPaths = [...relatedSection.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/gi)]
      .map(([, href]) => new URL(decodeHtml(href), 'https://pdfkira.com').pathname);
    const expectedRelatedPaths = (post.relatedSlugs ?? []).map((relatedSlug) => `/blog/${relatedSlug}`);
    if (
      relatedPaths.length !== 3 ||
      new Set(relatedPaths).size !== relatedPaths.length ||
      expectedRelatedPaths.some((relatedPath) => !relatedPaths.includes(relatedPath)) ||
      relatedPaths.includes(`/blog/${post.slug}`)
    ) {
      throw new Error(`Related guides links are missing, duplicated, or invalid: ${url}`);
    }

    const title = decodeHtml(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    const description = decodeHtml(getMetaContent(html, 'name', 'description') ?? '');
    if (title.length > 60) throw new Error(`Blog title exceeds 60 characters (${title.length}): ${url}`);
    if (description.length < 140 || description.length > 160) {
      throw new Error(`Blog description must be 140-160 characters (${description.length}): ${url}`);
    }
    if (description.trim().toLowerCase() === post.title.trim().toLowerCase()) {
      throw new Error(`Blog description duplicates the title: ${url}`);
    }

    const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
    if (canonical !== url) throw new Error(`Blog canonical mismatch: ${url}`);
    if (canonical && [...oldSlugs].some((oldSlug) => canonical === `https://pdfkira.com/blog/${oldSlug}`)) {
      throw new Error(`Blog canonical points to a legacy URL: ${canonical}`);
    }
    if (!/index\s*,\s*follow/i.test(getMetaContent(html, 'name', 'robots') ?? '')) {
      throw new Error(`Blog page is not explicitly indexable: ${url}`);
    }
    if ((html.match(/<h1\b/gi) ?? []).length !== 1) {
      throw new Error(`Blog page must have exactly one H1: ${url}`);
    }

    const ogTitle = decodeHtml(getMetaContent(html, 'property', 'og:title') ?? '');
    const ogDescription = decodeHtml(getMetaContent(html, 'property', 'og:description') ?? '');
    const ogImage = getMetaContent(html, 'property', 'og:image');
    if (
      getMetaContent(html, 'property', 'og:type') !== 'article' ||
      ogTitle !== title ||
      ogDescription !== description ||
      getMetaContent(html, 'property', 'og:url') !== url ||
      !ogImage
    ) {
      throw new Error(`Blog Open Graph tags are incomplete or inconsistent: ${url}`);
    }
    if (
      getMetaContent(html, 'name', 'twitter:card') !== 'summary_large_image' ||
      decodeHtml(getMetaContent(html, 'name', 'twitter:title') ?? '') !== title ||
      decodeHtml(getMetaContent(html, 'name', 'twitter:description') ?? '') !== description ||
      getMetaContent(html, 'name', 'twitter:url') !== url ||
      getMetaContent(html, 'name', 'twitter:image') !== ogImage
    ) {
      throw new Error(`Blog Twitter card tags are incomplete or inconsistent: ${url}`);
    }

    const schemas = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
      .map((match) => {
        try {
          return JSON.parse(match[1]) as Record<string, any>;
        } catch {
          throw new Error(`Blog page has invalid JSON-LD: ${url}`);
        }
      });
    const blogPosting = schemas.find((schema) => schema['@type'] === 'BlogPosting');
    if (!blogPosting) throw new Error(`BlogPosting JSON-LD is missing: ${url}`);
    if (
      blogPosting.headline !== post.title ||
      blogPosting.description !== description ||
      blogPosting.datePublished !== post.publishedAt ||
      blogPosting.dateModified !== (post.updatedAt || post.publishedAt) ||
      !blogPosting.author ||
      !blogPosting.publisher ||
      !blogPosting.image ||
      blogPosting.mainEntityOfPage?.['@id'] !== url
    ) {
      throw new Error(`BlogPosting JSON-LD is incomplete or inconsistent: ${url}`);
    }

    const faqCount = hasFaqQuestions(post.content);
    const faqPage = schemas.find((schema) => schema['@type'] === 'FAQPage');
    if ((faqCount > 0 && faqPage?.mainEntity?.length !== faqCount) || (faqCount === 0 && faqPage)) {
      throw new Error(`FAQPage JSON-LD does not match the post's FAQ content: ${url}`);
    }
    if (post.slug === 'edit-hindi-nepali-text-pdf') {
      const devanagariQuestions = [...post.content.matchAll(/^###\s+(.+[\u0900-\u097f].*)$/gm)]
        .map(([, question]) => question);
      const schemaQuestions = (faqPage?.mainEntity ?? [])
        .map((entity: { name?: string }) => entity.name);
      if (
        !/<html\b[^>]*\blang="en"/i.test(html) ||
        !/<meta\s+charset="UTF-8"/i.test(html) ||
        /�|Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]/u.test(html) ||
        devanagariQuestions.length < 2 ||
        devanagariQuestions.some((question) => !schemaQuestions.includes(question)) ||
        !html.includes('मुझे यह दस्तावेज़ चाहिए।') ||
        !html.includes('यो कागजात मलाई चाहिन्छ।')
      ) {
        throw new Error(`Hindi/Nepali guide has invalid UTF-8 rendering or Devanagari FAQ JSON-LD: ${url}`);
      }
    }
  }

  console.log('Inbound related-guide links per post:');
  for (const post of blogPosts) {
    console.log(`  ${post.slug}: ${inboundCounts.get(post.slug) ?? 0}`);
  }
}

function readSitemap(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Sitemap not found: ${path.relative(repositoryRoot, filePath)}`);
  }

  const content = fs.readFileSync(filePath, 'utf8');
  if (
    !content.startsWith('<?xml version="1.0" encoding="UTF-8"?>') ||
    !content.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">') ||
    !content.includes('</urlset>')
  ) {
    throw new Error(`Invalid sitemap XML structure: ${path.relative(repositoryRoot, filePath)}`);
  }

  const urls = [...content.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  if (urls.length === 0) {
    throw new Error(`Sitemap is empty: ${path.relative(repositoryRoot, filePath)}`);
  }

  const duplicates = urls.filter((url, index) => urls.indexOf(url) !== index);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate URLs in sitemap: ${duplicates.join(', ')}`);
  }

  for (const url of urls) {
    const pathname = new URL(url).pathname;
    if (pathname !== '/' && pathname.endsWith('/')) {
      throw new Error(`Non-canonical trailing slash in sitemap URL: ${url}`);
    }
  }

  const nonCanonical = urls.filter((url) => {
    const pathname = new URL(url).pathname;
    return /^\/(edit|merge|split|compress|transform|protect|unlock|rotate|word-to|jpg-to|pdf-to-excel|ocr-pdf|sign-pdf)(?:-pdf)?$/.test(pathname);
  });
  if (nonCanonical.length > 0) {
    throw new Error(`Non-canonical root tool URLs in sitemap: ${nonCanonical.join(', ')}`);
  }

  for (const requiredUrl of requiredUrls) {
    if (!urls.includes(requiredUrl)) {
      throw new Error(`Required URL missing from sitemap: ${requiredUrl}`);
    }
  }

  const toolUrls = urls.filter((url) => new URL(url).pathname.startsWith('/tools/'));
  if (toolUrls.length !== canonicalToolPaths.length) {
    throw new Error(`Expected ${canonicalToolPaths.length} canonical registry tools in sitemap, found ${toolUrls.length}.`);
  }

  for (const tool of tools.filter((entry) => entry.status === 'available')) {
    const canonicalUrl = `https://pdfkira.com${getToolPath(tool.slug)}`;
    if (toolUrls.filter((url) => url === canonicalUrl).length !== 1) {
      throw new Error(`Expected exactly one canonical sitemap URL for registry tool: ${tool.slug}`);
    }
  }

  return { content, urls };
}

const generated = readSitemap(generatedPath);
const deployed = readSitemap(deployedPath);

verifyBlogPages(path.dirname(generatedPath), generated.urls);

if (generated.content !== deployed.content) {
  throw new Error('Deployed sitemap differs from the generated dist sitemap. Run copy-dist before deployment.');
}

console.log(`Sitemap verification passed: ${generated.urls.length} unique URLs.`);
