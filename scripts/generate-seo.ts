import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import {
  blogPosts,
  getCanonicalToolPaths,
  getShortBlogTitle,
  getToolPath,
  resolveBlogToolLinks,
  resumeBuilderSeo,
  tools,
  type ToolRecord,
} from '../artifacts/api-server/src/lib/content.ts';
import { getToolSeoContent } from '../artifacts/pdf-tools/src/lib/toolSeoContent.ts';
import {
  EDIT_PDF_APPLICATION_DESCRIPTION,
  EDIT_PDF_META_DESCRIPTION,
  EDIT_PDF_SEO_TITLE,
} from '../artifacts/pdf-tools/src/data/toolSeoContent.ts';
import { resolveToolOgImage, toolsSEO } from '../artifacts/pdf-tools/src/data/seoConfig.js';
import { clientToolContent } from '../artifacts/pdf-tools/src/data/clientToolContent';
import { aiJobsFaqs } from '../artifacts/pdf-tools/src/data/aiJobsFaqs.ts';
import { getToolContentRequirements } from '../artifacts/pdf-tools/src/data/toolContentRequirements.ts';
import { gigCategorySections, gigPlatforms } from '../data/gig-platforms.ts';
import { toolCategories } from '../artifacts/pdf-tools/src/data/toolCategories.ts';
import { PDF_TO_MARKDOWN_CONTENT } from '../artifacts/api-server/src/lib/pdfToMarkdownContent.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const siteUrl = 'https://pdfkira.com';
// The Vite build output is the single source for generated SEO files.
const outDirs = [path.resolve(__dirname, '../artifacts/pdf-tools/dist/public')];

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const GOOGLE_TAG_SNIPPET = `
    <!-- Google tag (gtag.js) -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-K58M67QSPV"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());

      gtag('config', 'G-K58M67QSPV');
    </script>`;

const SEO_FALLBACK_STYLE = '#seo-fallback { display: none !important; }';
const SEO_NOSCRIPT_STYLE = '#seo-fallback { display: block !important; }';
const SEO_FALLBACK_RUNTIME = `
    <script>
      (function () {
        var root = document.getElementById('root');
        var fallback = document.getElementById('seo-fallback');
        if (!root || !fallback) return;
        var observer = new MutationObserver(function () {
          if (root.childNodes.length > 0) {
            fallback.remove();
            observer.disconnect();
          }
        });
        observer.observe(root, { childList: true });
      })();
    </script>`;

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function injectGoogleTagIntoHtml(html: string) {
  const headMatch = html.match(/<head\b[^>]*>/i);
  if (!headMatch) return html;

  const headTag = headMatch[0];
  const deduped = html.replace(new RegExp(escapeRegex(GOOGLE_TAG_SNIPPET), 'gi'), '');
  return deduped.replace(headTag, `${headTag}${GOOGLE_TAG_SNIPPET}`);
}

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

// Read asset paths from the built index.html
function getAssetPaths(outDir: string): { jsPath: string; cssPath: string } {
  const indexPath = path.join(outDir, 'index.html');
  
  if (!fs.existsSync(indexPath)) {
    console.warn(`index.html not found at ${indexPath}, using fallback asset paths`);
    return { jsPath: '/assets/index.js', cssPath: '/assets/index.css' };
  }
  
  const indexContent = fs.readFileSync(indexPath, 'utf-8');
  
  // Extract JS path
  const jsMatch = indexContent.match(/src="(\/assets\/[^"]+\.js)"/);
  const jsPath = jsMatch ? jsMatch[1] : '/assets/index.js';
  
  // Extract CSS path
  const cssMatch = indexContent.match(/href="(\/assets\/[^"]+\.css)"/);
  const cssPath = cssMatch ? cssMatch[1] : '/assets/index.css';
  
  console.log(`Found assets: JS=${jsPath}, CSS=${cssPath}`);
  return { jsPath, cssPath };
}

function resolveAbsoluteImageUrl(image: string | undefined, fallback = `${siteUrl}/og/logo.webp`) {
  if (!image) return fallback;
  if (image.startsWith('http')) return image;
  return `${siteUrl}${image.startsWith('/') ? image : `/${image}`}`;
}

function formatArticleDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function dateOnly(value: string | undefined, fallback: string) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString().slice(0, 10);
}

function blogMarkdown(article: (typeof blogPosts)[number]) {
  return article.content
    .replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '')
    .replace(/^#\s+.+\n+/, '');
}

function blogDescription(article: (typeof blogPosts)[number]) {
  if (article.seoDescription) return article.seoDescription;
  if (article.excerpt && article.excerpt !== article.title) return article.excerpt;

  const firstParagraph = blogMarkdown(article)
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/[#*_`[\]]/g, '').replace(/\s+/g, ' ').trim())
    .find(Boolean);
  if (!firstParagraph) return article.title;
  return firstParagraph.length > 160 ? `${firstParagraph.slice(0, 157).trimEnd()}...` : firstParagraph;
}

function blogFaqItems(article: (typeof blogPosts)[number]) {
  const markdown = blogMarkdown(article);
  const headings = [...markdown.matchAll(/^(#{1,6})\s+(.+?)\s*$/gm)];
  const faqHeading = headings.find((heading) =>
    heading[1].length <= 2 && /^(?:frequently asked questions|faqs?)$/i.test(heading[2].trim()),
  );
  if (!faqHeading || faqHeading.index === undefined) return [];

  const sectionStart = faqHeading.index + faqHeading[0].length;
  const nextSection = headings.find(
    (heading) => heading.index !== undefined && heading.index >= sectionStart && heading[1].length <= 2,
  );
  const sectionEnd = nextSection?.index ?? markdown.length;
  const section = markdown.slice(sectionStart, sectionEnd);
  const questions = [...section.matchAll(/^#{3,6}\s+(.+?)\s*$/gm)];

  return questions.flatMap((question, index) => {
    const answerStart = (question.index ?? 0) + question[0].length;
    const answerEnd = questions[index + 1]?.index ?? section.length;
    const text = section
      .slice(answerStart, answerEnd)
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[`*_~]/g, '')
      .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
      .replace(/\s+/g, ' ')
      .trim();
    const name = question[1].replace(/[`*_~]/g, '').trim();
    return name && text ? [{ question: name, answer: text }] : [];
  });
}

function renderBlogArticleBody(article: (typeof blogPosts)[number]) {
  const markdown = resolveBlogToolLinks(blogMarkdown(article));
  const articleHtml = String(marked.parse(markdown));
  const publishedDate = formatArticleDate(article.publishedAt);
  const updatedDate = article.updatedAt ? formatArticleDate(article.updatedAt) : '';
  const articleText = `${article.title} ${article.excerpt ?? ''} ${markdown}`.toLowerCase();
  const relatedToolSlugs = [
    ['merge', 'merge-pdf'], ['compress', 'compress-pdf'], ['ocr', 'ocr-pdf'],
    ['edit', 'edit-pdf'], ['sign', 'sign-pdf'], ['convert', 'pdf-to-word'],
  ].filter(([keyword]) => articleText.includes(keyword)).map(([, slug]) => slug).slice(0, 3);
  const toolCtas = relatedToolSlugs.length
    ? `<section><h2>Try a PDF tool</h2><ul>${relatedToolSlugs.map((slug) => {
      const tool = tools.find((entry) => entry.slug === slug);
      return tool ? `<li><a href="${getToolPath(slug)}">${escapeHtml(tool.name)}</a> — ${escapeHtml(tool.shortDescription)}</li>` : '';
    }).join('')}</ul></section>`
    : '';
  const relatedPosts = (article.relatedSlugs ?? [])
    .map((slug) => blogPosts.find((post) => post.slug === slug))
    .filter((post): post is (typeof blogPosts)[number] => post !== undefined);
  const relatedGuides = relatedPosts.length
    ? `<section aria-labelledby="related-guides-heading"><h2 id="related-guides-heading">Related guides</h2><ul>${relatedPosts.map((post) =>
      `<li><a href="/blog/${encodeURIComponent(post.slug)}">${escapeHtml(getShortBlogTitle(post.title))}</a></li>`,
    ).join('')}</ul></section>`
    : '';

  return `<article>
  <div class="article-meta">
    <time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(publishedDate)}</time>
    <span>By PDFKira Team</span>
    <span>${article.readingMinutes} min read</span>
    ${updatedDate ? `<span>Updated ${escapeHtml(updatedDate)}</span>` : ''}
  </div>
  <div class="article-content">${articleHtml}</div>
  ${relatedGuides}
  ${toolCtas}
  <footer>
    <p>Published: <time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(publishedDate)}</time></p>
    ${updatedDate ? `<p>Updated: <time datetime="${escapeHtml(article.updatedAt ?? '')}">${escapeHtml(updatedDate)}</time></p>` : ''}
    <nav aria-label="Article navigation">
      <a href="/blog">← All Articles</a>
      <a href="/tools">Try Our PDF Tools →</a>
    </nav>
  </footer>
</article>`;
}

function toolPageUrl(slug: string) {
  return `${siteUrl}${getToolPath(slug)}`;
}

function renderBreadcrumbs(items: Array<{ name: string; url?: string }>) {
  return `<nav aria-label="Breadcrumb" class="mb-6 text-sm text-muted-foreground"><ol class="flex flex-wrap gap-2">${items.map((item, index) =>
    `<li>${index ? '<span aria-hidden="true">/</span> ' : ''}${item.url ? `<a href="${escapeHtml(item.url)}" class="underline">${escapeHtml(item.name)}</a>` : `<span aria-current="page">${escapeHtml(item.name)}</span>`}</li>`,
  ).join('')}</ol></nav>`;
}

function truncateDescriptionAtWord(value: string, limit = 155) {
  if (value.length <= limit) return value;
  const boundary = value.slice(0, limit - 3).lastIndexOf(' ');
  return `${value.slice(0, boundary > 0 ? boundary : limit - 3).trimEnd()}...`;
}

function getCategoryForTool(slug: string) {
  return toolCategories.find((category) => category.slugs.includes(slug) && getAvailableToolsForCategory(category).length > 0);
}

function getAvailableToolsForCategory(category: (typeof toolCategories)[number]) {
  return category.slugs
    .map((slug) => tools.find((tool) => tool.slug === slug))
    .filter((tool): tool is ToolRecord => Boolean(tool && tool.status === 'available'));
}

function renderToolInternalLinks(tool: ToolRecord) {
  const category = getCategoryForTool(tool.slug);
  const related = (category?.slugs ?? [])
    .filter((slug) => slug !== tool.slug)
    .map((slug) => tools.find((entry) => entry.slug === slug))
    .filter((entry): entry is ToolRecord => Boolean(entry && entry.status === 'available'))
    .slice(0, 4);
  return `${category ? `<section><h2>Explore ${escapeHtml(category.name)}</h2><p>${escapeHtml(category.description)}</p><ul>${related.map((entry) => `<li><a href="${getToolPath(entry.slug)}">${escapeHtml(entry.name)}</a> — ${escapeHtml(entry.shortDescription)}</li>`).join('')}</ul><p><a href="/categories/${category.id}">Browse all ${escapeHtml(category.name)} →</a></p></section>` : ''}<section><h2>More PDF tools</h2><p><a href="/tools">Browse all PDF tools →</a> · <a href="/blog">Read PDF guides →</a></p></section>`;
}

function renderCategoryPageHtml(category: typeof toolCategories[number], assets: { jsPath: string; cssPath: string }) {
  const available = getAvailableToolsForCategory(category);
  const canonical = `${siteUrl}/categories/${category.id}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: category.name,
    description: category.description,
    itemListElement: available.map((tool, index) => ({
      '@type': 'ListItem', position: index + 1, name: tool.name, url: toolPageUrl(tool.slug),
    })),
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(category.name)} | PDFKira</title><meta name="description" content="${escapeHtml(category.description)}"><link rel="canonical" href="${canonical}"><script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script><link rel="stylesheet" href="${assets.cssPath}"><style>${SEO_FALLBACK_STYLE}</style></head><body><div id="seo-fallback" style="display:block"><main><${'h1'}>${escapeHtml(category.name)}</h1>${renderBreadcrumbs([{ name: 'Home', url: '/' }, { name: 'Tools', url: '/tools' }, { name: category.name }])}<p>${escapeHtml(category.description)}</p>  <section><h2>Tools in this category</h2><ul>${available.map((tool) => `<li><a href="${getToolPath(tool.slug)}">${escapeHtml(tool.name)}</a> — ${escapeHtml(tool.shortDescription)}</li>`).join('')}</ul></section><section><h2>Related categories</h2><ul>${toolCategories.filter((other) => other.id !== category.id).slice(0, 4).map((other) => `<li><a href="/categories/${other.id}">${escapeHtml(other.name)}</a></li>`).join('')}</ul></section></main></div><div id="root"></div><script type="module" src="${assets.jsPath}"></script>${SEO_FALLBACK_RUNTIME}</body></html>`;
}

function renderToolPageHtml(tool: ToolRecord, assets: { jsPath: string; cssPath: string }) {
  if (tool.slug === PDF_TO_MARKDOWN_CONTENT.slug) {
    const canonical = toolPageUrl(tool.slug);
    const ogImageUrl = resolveAbsoluteImageUrl(resolveToolOgImage(tool.slug, `${siteUrl}/og/logo.webp`));
    const structuredData = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'SoftwareApplication',
          name: PDF_TO_MARKDOWN_CONTENT.title,
          description: PDF_TO_MARKDOWN_CONTENT.metaDescription,
          operatingSystem: 'Web',
          applicationCategory: 'Utility',
          url: canonical,
          offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
          isAccessibleForFree: true,
          featureList: [...PDF_TO_MARKDOWN_CONTENT.socialFeatureList],
        },
        {
          '@type': 'FAQPage',
          mainEntity: PDF_TO_MARKDOWN_CONTENT.faqs.map((faq) => ({
            '@type': 'Question',
            name: faq.question,
            acceptedAnswer: { '@type': 'Answer', text: faq.answer },
          })),
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Tools', item: `${siteUrl}/tools` },
            { '@type': 'ListItem', position: 3, name: PDF_TO_MARKDOWN_CONTENT.title, item: canonical },
          ],
        },
      ],
    };
    const specs = [
      ['Input', PDF_TO_MARKDOWN_CONTENT.technicalSpecs.input],
      ['Output', PDF_TO_MARKDOWN_CONTENT.technicalSpecs.output],
      ['Maximum file size', PDF_TO_MARKDOWN_CONTENT.technicalSpecs.maxFileSize],
      ['Maximum pages', PDF_TO_MARKDOWN_CONTENT.technicalSpecs.maxPages],
      ['Processing', PDF_TO_MARKDOWN_CONTENT.technicalSpecs.processing],
      ['Cost', PDF_TO_MARKDOWN_CONTENT.technicalSpecs.cost],
    ];
    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(PDF_TO_MARKDOWN_CONTENT.seoTitle)}</title>
    <meta name="description" content="${escapeHtml(PDF_TO_MARKDOWN_CONTENT.metaDescription)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${escapeHtml(PDF_TO_MARKDOWN_CONTENT.seoTitle)}" />
    <meta property="og:description" content="${escapeHtml(PDF_TO_MARKDOWN_CONTENT.metaDescription)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${ogImageUrl}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="PDF to Markdown Converter on PDFKira" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(PDF_TO_MARKDOWN_CONTENT.seoTitle)}" />
    <meta name="twitter:description" content="${escapeHtml(PDF_TO_MARKDOWN_CONTENT.metaDescription)}" />
    <meta name="twitter:image" content="${ogImageUrl}" />
    <meta name="twitter:image:alt" content="PDF to Markdown Converter on PDFKira" />
    <link rel="stylesheet" href="${assets.cssPath}" />
    <style>${SEO_FALLBACK_STYLE}</style>
    <script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>
  </head>
  <body>
    <div id="seo-fallback" style="display:block">
      <main>
        ${renderBreadcrumbs([{ name: 'Home', url: '/' }, { name: 'Tools', url: '/tools' }, { name: PDF_TO_MARKDOWN_CONTENT.title }])}
        <header>
          <p>PDFKira</p>
          <h1>${escapeHtml(PDF_TO_MARKDOWN_CONTENT.title)}</h1>
          <p>${escapeHtml(PDF_TO_MARKDOWN_CONTENT.intro)}</p>
        </header>
        <section><h2>${escapeHtml(PDF_TO_MARKDOWN_CONTENT.howToHeading)}</h2><ol>${PDF_TO_MARKDOWN_CONTENT.howToSteps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol></section>
        <section><h2>Use cases</h2>${PDF_TO_MARKDOWN_CONTENT.useCases.map((item) => `<article><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p><p><strong>Example:</strong> ${escapeHtml(item.example)}</p></article>`).join('')}</section>
        <section><h2>Technical specifications</h2><dl>${specs.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl></section>
        <section><h2>Privacy and processing</h2><p>${escapeHtml(PDF_TO_MARKDOWN_CONTENT.privacyText)}</p></section>
        <section><h2>Limitations</h2><ul>${PDF_TO_MARKDOWN_CONTENT.limitations.map((limitation) => `<li>${escapeHtml(limitation)}</li>`).join('')}</ul></section>
        <section><h2>Frequently asked questions</h2>${PDF_TO_MARKDOWN_CONTENT.faqs.map((faq) => `<article><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p></article>`).join('')}</section>
        <section><h2>Related tools</h2><ul>${PDF_TO_MARKDOWN_CONTENT.relatedTools.map((item) => `<li><a href="${getToolPath(item.slug)}">${escapeHtml(item.name)}</a> — ${escapeHtml(item.reason)}</li>`).join('')}</ul></section>
      </main>
    </div>
    <div id="root"></div>
    <script type="module" src="${assets.jsPath}"></script>
    ${SEO_FALLBACK_RUNTIME}
    <noscript><style>${SEO_NOSCRIPT_STYLE}</style></noscript>
  </body>
</html>`;
  }

  const seoEntry = getToolSeoContent(tool.slug);
  const content = getToolContentRequirements(tool);
  const toolOgImage = resolveToolOgImage(tool.slug, `${siteUrl}/og/logo.webp`);
  const ogImageUrl = resolveAbsoluteImageUrl(toolOgImage);
  const isResumeBuilder = tool.slug === 'resume-builder';
  const isEditPdf = tool.slug === 'edit-pdf';
  const pageTitle = isEditPdf
    ? EDIT_PDF_SEO_TITLE
    : isResumeBuilder ? resumeBuilderSeo.title : tool.seoTitle;
  const metaDescription = isEditPdf
    ? EDIT_PDF_META_DESCRIPTION
    : isResumeBuilder
    ? resumeBuilderSeo.description
    : ['edit-pdf', 'transform-pdf'].includes(tool.slug)
    ? tool.seoDescription
    : truncateDescriptionAtWord(content.uniqueIntro);
  if (isResumeBuilder && metaDescription.length > 160) {
    throw new Error(`Resume Builder meta description exceeds 160 characters (${metaDescription.length}).`);
  }

  const howToSteps = isEditPdf && seoEntry ? seoEntry.howItWorks : content.howToSteps;
  const steps = howToSteps
    .map((step) => `<li><h3>${escapeHtml(step.title)}</h3><p>${escapeHtml(step.description)}</p></li>`)
    .join('');

  const whyUseHtml = (seoEntry?.whyUse || [])
    .map((w: any) => `<div><h3>${escapeHtml(w.title)}</h3><p>${escapeHtml(w.description)}</p></div>`)
    .join('');

  const contentFaqs = (isResumeBuilder || isEditPdf) && seoEntry ? seoEntry.faq : content.faqs;
  const howToHeading = isEditPdf
    ? seoEntry?.howToHeading ?? 'How it works'
    : isResumeBuilder && seoEntry?.howToHeading
    ? seoEntry.howToHeading
    : `How to use ${tool.name}`;
  const pageIntro = isResumeBuilder ? resumeBuilderSeo.intro : tool.shortDescription;
  const layouts = isResumeBuilder ? seoEntry?.layouts : undefined;

  const toolUrl = toolPageUrl(tool.slug);
  const editPdfLanguageSection = isEditPdf && seoEntry?.languageSection
    ? `<section><h2>${escapeHtml(seoEntry.languageSection.heading)}</h2>
        <p>${escapeHtml(seoEntry.languageSection.intro)}</p>
        <p lang="hi">${escapeHtml(seoEntry.languageSection.hindiLine)}</p>
        <p lang="ne">${escapeHtml(seoEntry.languageSection.nepaliLine)}</p>
        <h3>${escapeHtml(seoEntry.languageSection.fontsLabel)}</h3>
        <ul>${seoEntry.languageSection.fonts.map((font) => `<li>${escapeHtml(font)}</li>`).join('')}</ul>
        <p>${escapeHtml(seoEntry.languageSection.typing)}</p>
        <p>${escapeHtml(seoEntry.languageSection.limits)}</p>
      </section>`
    : '';
  const editPdfRelatedTools = isEditPdf && seoEntry?.relatedTools
    ? `<section><h2>Related tools</h2><ul>${seoEntry.relatedTools.map((item) => {
      const relatedTool = tools.find((entry) => entry.slug === item.slug && entry.status === 'available');
      if (!relatedTool) {
        throw new Error(`Related tool "${item.slug}" is not available in the tool registry for "${tool.slug}".`);
      }
      return `<li><a href="${getToolPath(item.slug)}">${escapeHtml(item.name)}</a> — ${escapeHtml(item.reason)}</li>`;
    }).join('')}</ul></section>`
    : '';
  const editPdfSeoBody = isEditPdf
    ? `${editPdfLanguageSection}
        <section><h2>How it works</h2><ol>${steps}</ol></section>
        <section><h2>Why use this tool</h2>${whyUseHtml}</section>
        <section><h2>Frequently asked questions</h2><ul>${contentFaqs.map((faq) => `<li><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p></li>`).join('')}</ul></section>
        ${editPdfRelatedTools}
        ${renderToolInternalLinks(tool)}
        <p><a href="/tools">Browse all PDF tools</a></p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="${escapeHtml(metaDescription)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${toolUrl}" />
    <meta property="og:title" content="${escapeHtml(pageTitle)}" />
    <meta property="og:description" content="${escapeHtml(metaDescription)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${toolUrl}" />
    <meta property="og:image" content="${ogImageUrl}" />
    ${isResumeBuilder ? `<meta property="og:image:alt" content="${escapeHtml(resumeBuilderSeo.ogImageAlt)}" />` : ''}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@pdfkira" />
    <meta name="twitter:creator" content="@pdfkira" />
    <meta name="twitter:title" content="${escapeHtml(pageTitle)}" />
    <meta name="twitter:description" content="${escapeHtml(metaDescription)}" />
    <meta name="twitter:image" content="${ogImageUrl}" />
    ${isResumeBuilder ? `<meta name="twitter:image:alt" content="${escapeHtml(resumeBuilderSeo.ogImageAlt)}" />` : ''}

    <!-- React SPA CSS -->
    <link rel="stylesheet" href="${assets.cssPath}" />

    <script>
      (function() {
        try {
          document.documentElement.classList.add('js');
        } catch (e) {
          // ignore
        }
      })();
    </script>
    <style>
      ${SEO_FALLBACK_STYLE}
    </style>

    <script type="application/ld+json">
      ${JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'SoftwareApplication',
            name: tool.name,
            operatingSystem: 'Web',
            applicationCategory: 'Utility',
            url: toolUrl,
            description: isEditPdf ? EDIT_PDF_APPLICATION_DESCRIPTION : metaDescription,
            ...(isEditPdf ? {} : {
              offers: {
                '@type': 'Offer',
                price: 0,
                priceCurrency: 'USD',
              },
            }),
          },
          {
            '@type': 'FAQPage',
            mainEntity: contentFaqs.map((faq) => ({
              '@type': 'Question',
              name: faq.question,
              acceptedAnswer: {
                '@type': 'Answer',
                text: faq.answer,
              },
            })),
          },
          ...(isResumeBuilder
            ? [{
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
                { '@type': 'ListItem', position: 2, name: 'Tools', item: `${siteUrl}/tools` },
                { '@type': 'ListItem', position: 3, name: tool.name, item: toolUrl },
              ],
            }]
            : []),
        ],
      }).replace(/</g, '\\u003c')}
    </script>
  </head>
  <body>
    <!-- SEO Fallback Content (visible to bots, hidden immediately when JS is enabled) -->
    <div id="seo-fallback" style="display: block;">
      <main>${renderBreadcrumbs([{ name: 'Home', url: '/' }, { name: 'Tools', url: '/tools' }, { name: tool.name }])}
        <header>
          <p>PDFKira</p>
          <h1>${escapeHtml(tool.name)}</h1>
          <p>${escapeHtml(pageIntro)}</p>
          ${isEditPdf && seoEntry?.pageSubheading ? `<p>${escapeHtml(seoEntry.pageSubheading)}</p>` : ''}
        </header>

        ${isEditPdf ? editPdfSeoBody : `
        <section><h2>About ${escapeHtml(tool.name)}</h2><p>${escapeHtml(content.uniqueIntro)}</p></section>
        <section><h2>${escapeHtml(howToHeading)}</h2><ol>${steps}</ol></section>
        ${content.useCases.length ? `<section><h2>Common use cases</h2>${content.useCases.map((item) => `<article><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>${item.example ? `<p><strong>Example:</strong> ${escapeHtml(item.example)}</p>` : ''}</article>`).join('')}</section>` : ''}
        ${layouts ? `<section><h2>${escapeHtml(layouts.title)}</h2><p>${escapeHtml(layouts.description)}</p></section>` : ''}
        <section><h2>Technical specifications</h2><dl><dt>Input formats</dt><dd>${escapeHtml(content.technicalSpecs.inputFormats.join(', '))}</dd><dt>Output formats</dt><dd>${escapeHtml(content.technicalSpecs.outputFormats.join(', '))}</dd><dt>Maximum file size</dt><dd>${escapeHtml(content.technicalSpecs.maxFileSize)}</dd><dt>Typical processing time</dt><dd>${escapeHtml(content.technicalSpecs.processingTime)}</dd></dl></section>
        <section><h2>Privacy and processing</h2><p>${escapeHtml(content.privacyModel.description)}</p><p>Processing model: ${escapeHtml(content.privacyModel.type)}.</p></section>
        <section><h2>Limitations and considerations</h2><ul>${content.limitations.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>
        <section><h2>Why use this tool</h2>${whyUseHtml}</section>
        <section><h2>Frequently asked questions</h2><ul>${contentFaqs.map((faq) => `<li><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p></li>`).join('')}</ul></section>
        ${renderToolInternalLinks(tool)}
        ${content.relatedTools.length ? `<section><h2>Related tools</h2><ul>${content.relatedTools.map((item) => {
          const relatedTool = tools.find((entry) => entry.slug === item.toolSlug && entry.status === 'available');
          if (!relatedTool) throw new Error(`Related tool "${item.toolSlug}" is not available in the tool registry.`);
          return `<li><a href="${getToolPath(item.toolSlug)}">${escapeHtml(relatedTool.name)}</a>${item.reason ? ` — ${escapeHtml(item.reason)}` : ''}</li>`;
        }).join('')}</ul></section>` : ''}
        ${content.proTips?.length ? `<section><h2>Pro tips</h2><ul>${content.proTips.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>` : ''}
        ${content.commonMistakes?.length ? `<section><h2>Common mistakes to avoid</h2><ul>${content.commonMistakes.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>` : ''}

        <p><a href="/tools">Browse all PDF tools</a></p>`}
      </main>
    </div>

    <!-- React Mount Point -->
    <div id="root"></div>

    <!-- React SPA Bundle -->
    <script type="module" src="${assets.jsPath}"></script>

    ${SEO_FALLBACK_RUNTIME}
    <noscript>
      <style>${SEO_NOSCRIPT_STYLE}</style>
    </noscript>
  </body>
</html>`;

  return injectGoogleTagIntoHtml(html);
}

function renderClientToolPageHtml(tool: (typeof clientToolContent)[number], assets: { jsPath: string; cssPath: string }) {
  const canonical = toolPageUrl(tool.slug);
  const benefits = tool.benefits
    .map((benefit) => `<article><h3>${escapeHtml(benefit.title)}</h3><p>${escapeHtml(benefit.description)}</p></article>`)
    .join('');
  const faqs = tool.faqs
    .map((faq) => `<li><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p></li>`)
    .join('');
  const related = tool.related
    .map((item) => `<li><a href="${escapeHtml(getToolPath(item.toolSlug))}">${escapeHtml(item.label)}</a></li>`)
    .join('');
  const expansion = `
        <section><h2>When to use ${escapeHtml(tool.name)}</h2>
          <p>${escapeHtml(tool.intro)} This workflow is useful when you need a quick result without installing a desktop PDF application. It creates a separate output file, so you can compare the result with the source before sharing it.</p>
          <div><h3>Routine document work</h3><p>Use this tool for finished documents that need one focused operation before an upload, review, meeting, or handoff. Check the source first, choose the smallest useful page range, and give the downloaded file a clear name.</p></div>
          <div><h3>Private working copies</h3><p>The page is designed for browser-based processing. Even when a workflow runs locally, you should still use a trusted device, keep your browser updated, and avoid leaving downloaded documents in a shared downloads folder.</p></div>
          <div><h3>Final quality check</h3><p>PDF structures vary. Fonts, scans, tables, signatures, forms, and unusual page layouts can affect results, so open the output in a PDF viewer and verify the portions that matter before relying on it.</p></div>
        </section>
        <section><h2>Technical details and limitations</h2>
          <dl><dt>Input</dt><dd>PDF files up to 50MB and 20 pages, subject to the limits shown by the upload control.</dd>
          <dt>Output</dt><dd>A PDF or document output described above; the exact result depends on the selected workflow and source structure.</dd>
          <dt>Processing</dt><dd>Browser-side processing is used for this tool. Large, image-heavy, encrypted, damaged, or complex files can require more memory or may not process successfully.</dd></dl>
          <ul><li>Review converted tables, recognized text, placed signatures, or other generated content manually.</li>
          <li>Password-protected or corrupted PDFs may need to be repaired or unlocked before processing.</li>
          <li>This tool is not a substitute for a certified signature provider, document-management system, or accessibility review.</li>
          <li>Keep the original document until the downloaded result has been checked.</li></ul>
        </section>
        <section><h2>Practical tips</h2>
          <ul><li>Use a clear, upright source PDF with readable text whenever possible.</li><li>Process fewer pages when a large file causes browser memory pressure.</li><li>Use the related tools below when the document needs another step before or after this workflow.</li><li>Do not upload a document unless you have permission to process and share it.</li></ul>
        </section>`;
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: tool.name,
        description: tool.description,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        url: canonical,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
      },
      {
        '@type': 'FAQPage',
        mainEntity: tool.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      },
    ],
  };

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(tool.title)}</title>
    <meta name="description" content="${escapeHtml(tool.description)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${escapeHtml(tool.title)}" />
    <meta property="og:description" content="${escapeHtml(tool.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${siteUrl}/og/logo.webp" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(tool.title)}" />
    <meta name="twitter:description" content="${escapeHtml(tool.description)}" />
    <meta name="twitter:url" content="${canonical}" />
    <meta name="twitter:image" content="${siteUrl}/og/logo.webp" />
    <meta name="twitter:site" content="@pdfkira" />
    <meta name="twitter:creator" content="@pdfkira" />
    <link rel="stylesheet" href="${assets.cssPath}" />
    <script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>
    <style>${SEO_FALLBACK_STYLE}</style>
  </head>
  <body>
    <div id="seo-fallback" style="display:block">
      <main>
        ${renderBreadcrumbs([{ name: 'Home', url: '/' }, { name: 'Tools', url: '/tools' }, { name: tool.name }])}
        <p><a href="/">PDFKira</a></p>
        <h1>${escapeHtml(tool.name)}</h1>
        <p>${escapeHtml(tool.intro)}</p>
        <section><h2>How it works</h2><ol>${tool.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol></section>
        <section><h2>Why use this tool</h2>${benefits}</section>
        ${expansion}
        <section><h2>Frequently asked questions</h2><ul>${faqs}</ul></section>
        <nav aria-label="Related tools"><h2>Related tools</h2><ul>${related}</ul></nav>
      </main>
    </div>
    <div id="root"></div>
    <script type="module" src="${assets.jsPath}"></script>
    ${SEO_FALLBACK_RUNTIME}
    <noscript><style>${SEO_NOSCRIPT_STYLE}</style></noscript>
  </body>
</html>`;
}

function renderToolsIndexHtml(assets: { jsPath: string; cssPath: string }) {
  const description =
    'Browse free online PDF tools to merge, split, compress, convert, and organize documents. Pick a secure browser-based workflow and get started with PDFKira.';
  const cards = tools
    .map(
      (tool) => `
        <li>
          <a href="${getToolPath(tool.slug)}" aria-label="Use ${escapeHtml(tool.name)}">
            <h2>${escapeHtml(tool.name)}</h2>
            <p>${escapeHtml(tool.shortDescription)}</p>
          </a>
        </li>`,
    )
    .join('');
  const categoryLinks = toolCategories
    .filter((category) => getAvailableToolsForCategory(category).length > 0)
    .map((category) => `<li><a href="/categories/${category.id}">${escapeHtml(category.name)}</a> — ${escapeHtml(category.description)}</li>`)
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>PDF Tools | PDFKira</title>
    <meta name="description" content="${description}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${siteUrl}/tools" />
    <meta property="og:title" content="PDF Tools | PDFKira" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${siteUrl}/tools" />
    <meta property="og:image" content="${siteUrl}/og/logo.webp" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@pdfkira" />
    <meta name="twitter:creator" content="@pdfkira" />

    <!-- React SPA CSS -->
    <link rel="stylesheet" href="${assets.cssPath}" />

    <script type="application/ld+json">
      ${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'PDFKira tools',
        itemListElement: tools.map((tool, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          item: {
            '@type': 'SoftwareApplication',
            name: tool.name,
            applicationCategory: 'Utility',
            operatingSystem: 'Web',
            url: toolPageUrl(tool.slug),
          },
        })),
      })}
    </script>
  </head>
  <body>
    <!-- SEO Fallback -->
    <div id="seo-fallback" style="display: block;">
      <main>
        <h1>PDFKira Tools</h1>
        <p>Free online PDF tools for merging, splitting, compressing, converting, organizing, and editing PDF files.</p>
        <ul>${cards}</ul>
        <section><h2>Browse by category</h2><ul>${categoryLinks}</ul></section>
      </main>
    </div>

    <!-- React Mount Point -->
    <div id="root"></div>

    <!-- React SPA Bundle -->
    <script type="module" src="${assets.jsPath}"></script>

    ${SEO_FALLBACK_RUNTIME}

    <noscript>
      <style>${SEO_NOSCRIPT_STYLE}</style>
    </noscript>
  </body>
</html>`;

  return injectGoogleTagIntoHtml(html);
}

function renderComparisonPageHtml(assets: { jsPath: string; cssPath: string }) {
  const title = 'iLovePDF vs Smallpdf vs PDFKira';
  const description =
    'Compare iLovePDF, Smallpdf, and PDFKira by features, free access, and privacy to find the right PDF workflow for you. Review options and choose a tool.';
  const canonical = `${siteUrl}/compare/ilovepdf-vs-smallpdf-vs-pdfkira`;

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${siteUrl}/og/logo.webp" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@pdfkira" />
    <meta name="twitter:creator" content="@pdfkira" />
    <link rel="stylesheet" href="${assets.cssPath}" />
    <style>${SEO_FALLBACK_STYLE}</style>
  </head>
  <body>
    <div id="root"></div>
    <div id="seo-fallback">
      <main>
        <h1>${title}</h1>
        <p>${description}</p>
        <h2>Compare PDF tools for your workflow</h2>
        <p>Consider the tools you need, whether free use meets your needs, how each service handles files, and whether you prefer a quick browser-based task or a larger platform. Features and limits can change, so review each provider's current terms before choosing.</p>
        <ul>
          <li>iLovePDF offers a broad collection of PDF utilities.</li>
          <li>Smallpdf focuses on common document workflows and a polished interface.</li>
          <li>PDFKira provides free core tools for common browser-based tasks without a required account.</li>
        </ul>
        <h2>Frequently asked questions</h2>
        <h3>Is PDFKira free?</h3>
        <p>PDFKira's core tools are currently free to use for common document workflows.</p>
        <h3>Do I need an account to use PDFKira?</h3>
        <p>No account is required for the core browser-based workflows.</p>
        <h3>Which PDF service should I choose?</h3>
        <p>Choose the service that supports your file format, features, privacy needs, and expected usage.</p>
        <p><a href="/tools">Browse PDF tools</a> or try <a href="${getToolPath('merge-pdf')}">Merge PDF</a>.</p>
      </main>
    </div>
    <script type="module" src="${assets.jsPath}"></script>
    ${SEO_FALLBACK_RUNTIME}
    <noscript><style>${SEO_NOSCRIPT_STYLE}</style></noscript>
  </body>
</html>`;
}

function renderEditorialPageHtml(
  page: {
    path: string;
    title: string;
    description: string;
    body: string;
    heading?: string;
    jsonLd?: Record<string, unknown>;
    additionalJsonLd?: Record<string, unknown>[];
    ogType?: 'article' | 'website';
    ogImage?: string;
  },
  assets: { jsPath: string; cssPath: string },
) {
  const canonical = `${siteUrl}${page.path}`;
  const title = page.title.endsWith('| PDFKira') ? page.title : `${page.title} | PDFKira`;
  const schemas = [page.jsonLd, ...(page.additionalJsonLd ?? [])].filter(
    (schema): schema is Record<string, unknown> => Boolean(schema),
  );
  const jsonLd = schemas
    .map((schema, index) => {
      const id = index === 0 ? 'structured-data-jsonld' : `additional-structured-data-jsonld-${index}`;
      return `<script id="${id}" type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`;
    })
    .join('\n');
  const ogImage = page.ogImage || `${siteUrl}/og/logo.webp`;
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:type" content="${page.ogType || 'website'}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${escapeHtml(ogImage)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(page.description)}" />
    <meta name="twitter:url" content="${canonical}" />
    <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
${jsonLd ? `    ${jsonLd}\n` : ''}    <link rel="stylesheet" href="${assets.cssPath}" />
    <style>${SEO_FALLBACK_STYLE}</style>
  </head>
  <body>
    <div id="seo-fallback" style="display:block"><main><h1>${escapeHtml(page.heading || page.title)}</h1>${page.body}</main></div>
    <div id="root"></div>
    <script type="module" src="${assets.jsPath}"></script>
    ${SEO_FALLBACK_RUNTIME}
    <noscript><style>${SEO_NOSCRIPT_STYLE}</style></noscript>
  </body>
</html>`;
}

function renderGigPlatformsDirectory() {
  const platformAnchor = (name: string) =>
    `gig-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  const categoryFilters = gigCategorySections
    .map((category) => `<button type="button" aria-pressed="false" class="rounded-full border border-border bg-background px-4 py-2 text-sm font-medium text-foreground">${escapeHtml(category.title.replace(/^[^ ]+ /, ''))}</button>`)
    .join('');
  const categorySectionsHtml = gigCategorySections.map((category) => {
    const matchingPlatforms = gigPlatforms.filter((platform) => platform.categories.includes(category.id));
    if (matchingPlatforms.length === 0) return '';

    const cards = matchingPlatforms.map((platform) => {
      const isPrimaryCategory = platform.categories[0] === category.id;
      const visitUrl = platform.referralUrl || platform.signupUrl;
      const beginnerBadge = platform.beginnerFriendly
        ? '<span class="rounded-full border border-border px-2.5 py-1 text-xs font-medium">Beginner friendly</span>'
        : '';
      const ratingNote = platform.ratingNote
        ? `<span class="w-full text-xs text-muted-foreground">${escapeHtml(platform.ratingNote)}</span>`
        : '';
      const referralLabel = platform.referralUrl
        ? '<span class="text-xs text-muted-foreground">(referral)</span>'
        : '';
      const anchor = isPrimaryCategory ? ` id="${platformAnchor(platform.name)}"` : '';
      return `<article${anchor} class="flex h-full min-w-0 flex-col rounded-2xl border border-border/70 bg-card p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-foreground"><a href="${escapeHtml(platform.signupUrl)}" target="_blank" rel="noopener noreferrer" class="text-primary underline-offset-4 hover:underline">${escapeHtml(platform.name)}</a></h3>
  <p class="mt-2 flex-1 text-sm leading-6 text-muted-foreground">${escapeHtml(platform.description)}</p>
  <ul class="mt-4 list-disc space-y-1 pl-5 text-sm leading-5 text-foreground">${platform.taskExamples.map((example) => `<li>${escapeHtml(example)}</li>`).join('')}</ul>
  <div class="mt-4 flex min-w-0 flex-wrap gap-2"><span class="max-w-full whitespace-normal break-words rounded-full bg-secondary px-2.5 py-1 text-left text-xs font-medium leading-4 text-secondary-foreground">${escapeHtml(platform.payRange)}</span>${beginnerBadge}${ratingNote}</div>
  <div class="mt-5 flex items-center gap-2"><a href="${escapeHtml(visitUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex h-10 items-center justify-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground">Visit site →</a>${referralLabel}</div>
</article>`;
    }).join('');

    return `<section class="mb-12" aria-labelledby="category-${category.id}">
  <h2 id="category-${category.id}" class="mb-5 text-2xl font-semibold tracking-tight text-foreground">${escapeHtml(category.title)}</h2>
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">${cards}</div>
</section>`;
  }).join('');

  return `<section class="container mx-auto max-w-6xl px-4 py-12 md:px-6" aria-labelledby="gig-platforms-title">
  <div class="mb-8 max-w-3xl">
    <h2 id="gig-platforms-title" class="text-3xl font-bold tracking-tight text-foreground md:text-4xl">Non-Technical AI Gig Platforms</h2>
    <p class="mt-4 text-base leading-7 text-muted-foreground md:text-lg">Explore remote AI tasks and data collection projects across translation, video recording, photo collection, handwriting, and response review. Some projects are suitable for beginners, though screening, task availability, and qualifications vary by platform.</p>
  </div>
  <div class="mb-8 flex flex-wrap gap-2" aria-label="Filter platforms by task category">
    <button type="button" aria-pressed="true" class="rounded-full border border-primary bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">All</button>
    ${categoryFilters}
  </div>
  ${categorySectionsHtml}
</section>`;
}

function renderAiJobsFaqs() {
  return `<section class="container mx-auto max-w-3xl px-4 py-16 md:px-6" aria-labelledby="faq-title">
  <h2 id="faq-title" class="text-3xl font-bold tracking-tight text-foreground">Frequently Asked Questions</h2>
  <div class="mt-8 space-y-4">${aiJobsFaqs.map((faq) => `<details class="rounded-xl border border-border/70 bg-card p-5">
    <summary class="cursor-pointer text-lg font-medium text-foreground">${escapeHtml(faq.question)}</summary>
    <p class="mt-4 text-base leading-7 text-muted-foreground">${escapeHtml(faq.answer)}</p>
  </details>`).join('')}</div>
</section>`;
}

function renderAiJobsPageBody() {
  return `${renderGigPlatformsDirectory()}
${renderAiJobsFaqs()}`;
}

function getStaticPages() {
  const pages = [
    {
      path: '/about',
      title: 'About Us',
      description: 'Learn about PDFKira and our commitment to useful, privacy-conscious PDF tools.',
      body: '<h2>Our Mission</h2><p>PDFKira provides a focused set of PDF tools designed to make document work straightforward and accessible.</p><h2>Privacy First</h2><p>Many tools work directly in your browser. For server-assisted processing, files are transferred securely and temporary copies are removed within one hour.</p><h2>Free for Everyone</h2><p>Core PDFKira tools are available without an account.</p>',
    },
    {
      path: '/blog',
      title: 'Blog and Guides',
      description: 'Guides and practical advice for working with PDFs and document tools.',
      body: `<ul>${blogPosts.map((post) => `<li><a href="/blog/${encodeURIComponent(post.slug)}">${escapeHtml(post.title)}</a><p>${escapeHtml(post.excerpt)}</p></li>`).join('')}</ul>`,
    },
    {
      path: '/ai-jobs',
      title: 'AI Jobs – Latest Remote AI & Machine Learning Jobs',
      heading: 'AI Jobs',
      description: 'Browse remote AI jobs and non-technical paid AI training tasks, data collection gigs, translation, video, photo, and annotation projects.',
      body: renderAiJobsPageBody(),
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: aiJobsFaqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    },
    {
      path: '/reviews',
      title: 'Reviews | PDFKira',
      description: 'Read community reviews of PDFKira and share your experience with our free PDF tools.',
      body: '<p>Read approved community feedback and share your experience using PDFKira.</p>',
    },
    {
      path: '/contact',
      title: 'Contact Us',
      description: 'Contact PDFKira for support, feedback, or business inquiries.',
      body: '<p>For general questions, feedback, or business inquiries, email <a href="mailto:contact@pdfkira.com">contact@pdfkira.com</a>. For support with tools and document processing, email <a href="mailto:support@pdfkira.com">support@pdfkira.com</a>.</p>',
    },
    {
      path: '/privacy',
      title: 'Privacy Policy',
      description: 'How PDFKira handles uploaded files, analytics, cookies, and personal information.',
      body: '<h2>File processing and storage</h2><p>Many PDFKira tools process files locally in your browser. Where a tool requires server-side processing, files are transmitted over HTTPS. Uploaded and generated temporary files are automatically deleted from our servers within one hour after processing.</p><h2>Analytics and cookies</h2><p>PDFKira uses Google Analytics to understand site usage and improve the service. Google Analytics may use cookies or similar technologies under its own policies. The site also stores limited preferences in your browser. You can manage or delete cookies and browser storage through your browser settings.</p><h2>Personal information</h2><p>PDFKira does not sell personal information. Do not upload documents unless you have the right to process them and are comfortable using the selected tool.</p><h2>Contact</h2><p>Questions about this policy can be sent to <a href="mailto:contact@pdfkira.com">contact@pdfkira.com</a>.</p>',
    },
    {
      path: '/terms',
      title: 'Terms of Service',
      description: 'Terms that apply when using PDFKira tools and services.',
      body: '<h2>Acceptance and lawful use</h2><p>By using PDFKira, you agree to these terms and to use the service only for lawful purposes without infringing others’ rights or disrupting their use.</p><h2>Your files</h2><p>You retain ownership of your documents. You are responsible for having the rights and permissions needed to process files you provide.</p><h2>Availability and results</h2><p>The service is provided “as is” and “as available.” Access may be interrupted, and outputs should be reviewed for accuracy and suitability before use.</p><h2>Changes</h2><p>PDFKira may update, suspend, or discontinue features. Continued use after updated terms are posted constitutes acceptance of the updated terms.</p><h2>Contact</h2><p>Questions about these terms can be sent to <a href="mailto:contact@pdfkira.com">contact@pdfkira.com</a>.</p>',
    },
  ];

  const articles = blogPosts.map((post) => {
    const canonical = `${siteUrl}/blog/${encodeURIComponent(post.slug)}`;
    const faqs = blogFaqItems(post);
    return {
      path: `/blog/${encodeURIComponent(post.slug)}`,
      title: post.title,
      description: blogDescription(post),
      body: renderBlogArticleBody(post),
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: post.title,
        description: blogDescription(post),
        author: {
          '@type': 'Organization',
          name: 'PDFKira',
          url: siteUrl,
        },
        publisher: {
          '@type': 'Organization',
          name: 'PDFKira',
          url: siteUrl,
          logo: {
            '@type': 'ImageObject',
            url: `${siteUrl}/og/logo.webp`,
          },
        },
        datePublished: post.publishedAt,
        dateModified: post.updatedAt || post.publishedAt,
        mainEntityOfPage: {
          '@type': 'WebPage',
          '@id': canonical,
        },
        image: resolveAbsoluteImageUrl(post.coverImage, `${siteUrl}/og/logo.webp`),
      },
      additionalJsonLd: faqs.length
        ? [{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqs.map((faq) => ({
              '@type': 'Question',
              name: faq.question,
              acceptedAnswer: {
                '@type': 'Answer',
                text: faq.answer,
              },
            })),
          }]
        : [],
      ogType: 'article' as const,
      ogImage: resolveAbsoluteImageUrl(post.coverImage, `${siteUrl}/og/logo.webp`),
    };
  });

  return [...pages, ...articles];
}

function renderHomeSeoBlock() {
  const visibleTools = tools.filter((tool) => tool.status === 'available');
  const featuredSlugs = ['pdf-to-markdown', 'add-page-numbers', 'image-converter', 'qr-code-generator'];
  const featuredTools = featuredSlugs
    .map((slug) => visibleTools.find((tool) => tool.slug === slug))
    .filter((tool): tool is ToolRecord => Boolean(tool));
  const popularTools = visibleTools.filter((tool) => tool.popular).slice(0, 6);
  const renderCards = (items: ToolRecord[], label: string) =>
    items
      .map(
        (tool) => `
          <li>
            <a href="${getToolPath(tool.slug)}" aria-label="Use ${escapeHtml(tool.name)}">
              <h3>${escapeHtml(tool.name)}</h3>
              <p>${escapeHtml(tool.shortDescription)}</p>
            </a>
          </li>`,
      )
      .join('') || `<li>${escapeHtml(label)} are being updated. Browse <a href="/tools">all tools</a>.</li>`;

  return `<style>${SEO_FALLBACK_STYLE}</style>
<!-- SEO Fallback -->
<div id="seo-fallback" style="display: block;">
  <main>
    <h1>PDFKira — Free Online PDF Tools</h1>
    <p>Free online PDF tools for merging, splitting, compressing, converting, organizing, and editing PDF files.</p>
    <section>
      <h2>Featured Tools</h2>
      <ul>${renderCards(featuredTools, 'Featured tools')}</ul>
    </section>
    <section>
      <h2>Most Popular Tools</h2>
      <ul>${renderCards(popularTools, 'Popular tools')}</ul>
    </section>
    <p><a href="/tools">View all ${visibleTools.length} tools</a></p>
  </main>
</div>
<noscript><style>${SEO_NOSCRIPT_STYLE}</style></noscript>`;
}

function patchHomepageHtml(outDir: string) {
  const indexPath = path.join(outDir, 'index.html');
  if (!fs.existsSync(indexPath)) return;

  let content = fs.readFileSync(indexPath, 'utf-8');
  content = content.replace(
    /<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i,
    `<link rel="canonical" href="${siteUrl}/" />`,
  );
  content = content.replace(
    /<meta\s+property=["']og:url["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:url" content="${siteUrl}/" />`,
  );
  const homepageSchemas = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'PDFKira',
        url: siteUrl,
        logo: `${siteUrl}/og/logo.webp`,
        contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: 'support@pdfkira.com' },
      },
      {
        '@type': 'WebSite',
        name: 'PDFKira',
        url: `${siteUrl}/`,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${siteUrl}/tools?search={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  }).replace(/</g, '\\u003c')}</script>`;
  content = content.replace(/<\/head>/i, `${homepageSchemas}\n</head>`);
  if (content.indexOf('id="seo-fallback"') !== -1) {
    content = content.replace(/<!-- SEO Fallback -->[\s\S]*?<\/div>/, renderHomeSeoBlock());
    fs.writeFileSync(indexPath, content, 'utf-8');
    return;
  }

  content = injectGoogleTagIntoHtml(content);

  // Find the root mount point (<div ... id="root" ...>...</div>) without assuming exact whitespace
  const openTagMatch = content.match(/<div[^>]*id\s*=\s*["']root["'][^>]*>/i);
  if (!openTagMatch) {
    console.warn(`Could not find a root mount point in ${indexPath}; skipping homepage SEO patch.`);
    return;
  }

  const openTagEnd = content.indexOf(openTagMatch[0]) + openTagMatch[0].length;
  // Find the closing </div> for that root node after the opening tag
  const closeTagIndex = content.indexOf('</div>', openTagEnd);
  if (closeTagIndex === -1) {
    console.warn(`Could not find closing </div> for root in ${indexPath}; skipping homepage SEO patch.`);
    return;
  }

  const insertPos = closeTagIndex + '</div>'.length;

  const seoBlock = renderHomeSeoBlock();

  const patched = content.slice(0, insertPos) + '\n' + seoBlock + SEO_FALLBACK_RUNTIME + content.slice(insertPos);
  fs.writeFileSync(indexPath, patched, 'utf-8');
  console.log(`Patched homepage index.html with SEO fallback: ${indexPath}`);
}

function injectGoogleTagIntoAllHtmlFiles(outDir: string) {
  const stack = [outDir];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || !fs.existsSync(current)) continue;

    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && fullPath.endsWith('.html')) {
        const firstPathSegment = path.relative(outDir, fullPath).split(path.sep)[0];
        if (clientToolContent.some((tool) => tool.slug === firstPathSegment)) continue;
        const original = fs.readFileSync(fullPath, 'utf-8');
        const patched = injectGoogleTagIntoHtml(original);
        if (patched !== original) {
          fs.writeFileSync(fullPath, patched, 'utf-8');
        }
      }
    }
  }
}

function collectHtmlFiles(dir: string): string[] {
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectHtmlFiles(full));
    } else if (entry.isFile() && full.endsWith('.html')) {
      results.push(full);
    }
  }
  return results;
}

function removeStaleHtmlFiles(outDir: string) {
  for (const htmlFile of collectHtmlFiles(outDir)) {
    const relativePath = path.relative(outDir, htmlFile);
    if (relativePath !== 'index.html' && relativePath !== '404.html') {
      fs.unlinkSync(htmlFile);
    }
  }
}

function verifyGeneratedSeo(
  outDir: string,
  sitemapItems: Array<{ loc: string; changefreq: string }>,
  requireHomepage: boolean,
) {
  const vercelConfigPath = path.resolve(__dirname, '../vercel.json');
  let vercelConfig: { redirects?: unknown } = {};
  if (fs.existsSync(vercelConfigPath)) {
    try {
      vercelConfig = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf-8')) as { redirects?: unknown };
    } catch (error) {
      throw new Error(
        `Could not parse ${vercelConfigPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const redirects = Array.isArray(vercelConfig.redirects) ? vercelConfig.redirects : [];
  if (redirects.length === 0) {
    console.warn(
      `Warning: ${vercelConfigPath} does not define a redirects array; skipping redirect validation.`,
    );
  } else {
    const wwwRedirect = redirects.find(
      (redirect: any) =>
        redirect?.has?.some(
          (condition: any) => condition.type === 'host' && condition.value === 'www.pdfkira.com',
        ),
    ) as { destination?: string; statusCode?: number } | undefined;
    if (wwwRedirect?.destination !== `${siteUrl}/:path*` || wwwRedirect.statusCode !== 301) {
      throw new Error('Vercel must permanently redirect www.pdfkira.com to the canonical HTTPS host.');
    }
  }

  const sitemapPath = path.join(outDir, 'sitemap.xml');
  const sitemap = fs.readFileSync(sitemapPath, 'utf-8');
  if (!sitemap.startsWith('<?xml') || !sitemap.includes('<urlset') || !sitemap.includes('</urlset>')) {
    throw new Error(`Generated sitemap is not a valid urlset: ${sitemapPath}`);
  }
  if ((sitemap.match(/<url>/g) || []).length !== sitemapItems.length) {
    throw new Error(`Generated sitemap URL count does not match its route list: ${sitemapPath}`);
  }

  for (const { loc } of sitemapItems) {
    if (new URL(loc).origin !== siteUrl) {
      throw new Error(`Sitemap URL does not use the canonical origin: ${loc}`);
    }
    const pathname = new URL(loc).pathname;
    const routePath = pathname.endsWith('/') ? pathname : `${pathname}/`;
    const htmlPath = path.join(outDir, routePath, 'index.html');
    if (!fs.existsSync(htmlPath)) {
      if (pathname === '/' && !requireHomepage) continue;
      throw new Error(`Sitemap route has no generated HTML (would be a static-host 404): ${loc}`);
    }

    const html = fs.readFileSync(htmlPath, 'utf-8');
    const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
    if (!title || /404\s*-\s*Page Not Found/i.test(title)) {
      throw new Error(`Valid sitemap route has an empty or 404 title: ${loc}`);
    }
    const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
    if (canonical !== loc) {
      throw new Error(`Canonical mismatch on ${loc}; received ${canonical || 'none'}`);
    }
  }

  const robots = fs.readFileSync(path.join(outDir, 'robots.txt'), 'utf-8');
  if (!robots.includes(`Sitemap: ${siteUrl}/sitemap.xml`)) {
    throw new Error(`robots.txt does not reference the canonical sitemap: ${outDir}`);
  }

  const clientToolSlugs = new Set(clientToolContent.map((tool) => tool.slug));
  for (const tool of tools.filter((entry) => entry.status === 'available' && !clientToolSlugs.has(entry.slug))) {
    const aliasRedirect = redirects.find(
      (redirect: any) =>
        redirect?.source === `/${tool.slug}` && redirect?.destination === getToolPath(tool.slug),
    );
    if (
      redirects.length > 0 &&
      !clientToolContent.some((clientTool) => clientTool.slug === tool.slug) &&
      !aliasRedirect
    ) {
      throw new Error(`Missing legacy route redirect for tool: ${tool.slug}`);
    }

    const htmlPath = path.join(outDir, 'tools', tool.slug, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');
    const faqScript = html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/i)?.[1];
    if (!faqScript) throw new Error(`Missing structured data for tool route: ${tool.slug}`);

    let structuredData: any;
    try {
      structuredData = JSON.parse(faqScript);
    } catch {
      throw new Error(`Invalid JSON-LD on tool route: ${tool.slug}`);
    }
    const faqPage = structuredData['@graph']?.find((entry: any) => entry['@type'] === 'FAQPage');
    if (tool.slug === 'edit-pdf') {
      const expectedContent = getToolSeoContent('edit-pdf');
      const application = structuredData['@graph']?.find((entry: any) => entry['@type'] === 'SoftwareApplication');
      const pageMain = html.match(/<main>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const renderedTitle = (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/&amp;/g, '&');
      const renderedDescription = html.match(/<meta name="description" content="([^"]*)"/i)?.[1] ?? '';
      const faqSection = pageMain.match(/<section><h2>Frequently asked questions<\/h2><ul>([\s\S]*?)<\/ul><\/section>/i)?.[1] ?? '';
      const expectedFaqEntities = expectedContent?.faq.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: { '@type': 'Answer', text: faq.answer },
      })) ?? [];
      if (
        renderedTitle !== EDIT_PDF_SEO_TITLE ||
        renderedTitle.length !== 60 ||
        renderedDescription !== EDIT_PDF_META_DESCRIPTION ||
        renderedDescription.length >= 155 ||
        tools.some((entry) => entry.slug !== 'edit-pdf' && entry.seoTitle === renderedTitle) ||
        tools.some((entry) => entry.slug !== 'edit-pdf' && entry.seoDescription === renderedDescription) ||
        blogPosts.some((post) => post.title === renderedTitle || post.excerpt === renderedDescription)
      ) {
        throw new Error('Edit PDF title or description is incorrect, too long, or duplicated.');
      }

      if (
        !expectedContent ||
        (html.match(/<h1\b/gi) || []).length !== 1 ||
        !pageMain.includes(`<p lang="hi">${escapeHtml(expectedContent.languageSection?.hindiLine ?? '')}</p>`) ||
        !pageMain.includes(`<p lang="ne">${escapeHtml(expectedContent.languageSection?.nepaliLine ?? '')}</p>`) ||
        !pageMain.includes('Choose a Devanagari font') ||
        !pageMain.includes('Turn on phonetic typing') ||
        !faqPage ||
        structuredData['@graph'].filter((entry: any) => entry['@type'] === 'FAQPage').length !== 1 ||
        JSON.stringify(faqPage.mainEntity) !== JSON.stringify(expectedFaqEntities) ||
        expectedContent.faq.some((faq) =>
          !faqSection.includes(`<h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p>`),
        ) ||
        (html.match(/<script type="application\/ld\+json"/gi) || []).length !== 1
      ) {
        throw new Error('Edit PDF rendered headings, language lines, FAQ, and JSON-LD do not match.');
      }

      if (
        !application ||
        application.description !== EDIT_PDF_APPLICATION_DESCRIPTION ||
        'inLanguage' in application ||
        'offers' in application ||
        'aggregateRating' in application ||
        'review' in application
      ) {
        throw new Error('Edit PDF SoftwareApplication structured data contains unsupported claims.');
      }

      const visibleText = pageMain.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&');
      if (visibleText.includes('edit-pdf')) {
        throw new Error('Edit PDF visible page text contains the tool slug.');
      }

      const sitemapRoutes = new Set(sitemapItems.map((item) => new URL(item.loc).pathname.replace(/\/+$/, '') || '/'));
      for (const [, href] of pageMain.matchAll(/<a\b[^>]*href="([^"]+)"/gi)) {
        if (!href.startsWith('/')) throw new Error(`Edit PDF contains a non-relative internal link: ${href}`);
        const target = new URL(href, siteUrl);
        const normalizedPath = target.pathname.replace(/\/+$/, '') || '/';
        if (target.origin !== siteUrl || !sitemapRoutes.has(normalizedPath)) {
          throw new Error(`Edit PDF links to an unregistered route: ${href}`);
        }
      }
      if (!pageMain.includes(`href="${getToolPath('ocr-pdf')}"`)) {
        throw new Error('Edit PDF does not link to the registered OCR PDF tool.');
      }

      const editBlogSlug = 'edit-hindi-nepali-text-pdf';
      const editBlogUrl = `${siteUrl}/blog/${editBlogSlug}`;
      if (!sitemap.includes(`<loc>${siteUrl}${getToolPath('edit-pdf')}</loc>`) || !sitemap.includes(`<loc>${editBlogUrl}</loc>`)) {
        throw new Error('The Edit PDF or Hindi/Nepali guide URL is missing from the sitemap.');
      }
      const editBlogHtmlPath = path.join(outDir, 'blog', editBlogSlug, 'index.html');
      const editBlogHtml = fs.readFileSync(editBlogHtmlPath, 'utf-8');
      const articleBody = editBlogHtml.match(/<div class="article-content">([\s\S]*?)<\/div>/i)?.[1] ?? '';
      const articleLinks = [...articleBody.matchAll(/<a\b[^>]*href="([^"]+)"/gi)].map(([, href]) => href);
      if (
        editBlogHtml.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1] !== editBlogUrl ||
        !articleBody ||
        /(?:^|\s)(?:title|description|publishedAt):/i.test(articleBody.replace(/<[^>]*>/g, ' ')) ||
        /screenshot|<img\b/i.test(articleBody) ||
        articleLinks.length < 3 ||
        articleLinks.length > 8 ||
        articleLinks.some((href) => !href.startsWith('/') || !sitemapRoutes.has(new URL(href, siteUrl).pathname.replace(/\/+$/, '') || '/'))
      ) {
        throw new Error('The Hindi/Nepali guide has invalid metadata, article markup, or internal links.');
      }
      continue;
    }

    if (tool.slug === PDF_TO_MARKDOWN_CONTENT.slug) {
      const breadcrumb = structuredData['@graph']?.find((entry: any) => entry['@type'] === 'BreadcrumbList');
      if (
        !faqPage ||
        faqPage.mainEntity.length !== PDF_TO_MARKDOWN_CONTENT.faqs.length ||
        !breadcrumb ||
        !html.includes(`<h1>${escapeHtml(PDF_TO_MARKDOWN_CONTENT.title)}</h1>`) ||
        !html.includes('<h2>Technical specifications</h2>') ||
        !html.includes('<h2>Privacy and processing</h2>') ||
        !html.includes('<h2>Limitations</h2>')
      ) {
        throw new Error(`PDF to Markdown SEO fallback does not match its shared content: ${tool.slug}`);
      }
      continue;
    }
    const maxFaqCount = tool.slug === 'resume-builder' ? 10 : tool.slug === 'edit-pdf' ? 9 : 6;
    if (!faqPage || faqPage.mainEntity.length < 4 || faqPage.mainEntity.length > maxFaqCount) {
      throw new Error(`Tool route must have 4-${maxFaqCount} structured FAQ entries: ${tool.slug}`);
    }
    if (!html.includes('<h2>Why use this tool</h2>') || (html.match(/<div><h3>/g) || []).length < 3) {
      throw new Error(`Tool route is missing its three benefit blocks: ${tool.slug}`);
    }
  }

  for (const tool of clientToolContent) {
    const htmlPath = path.join(outDir, 'tools', tool.slug, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf-8');
    if (!html.includes(`<h1>${escapeHtml(tool.name)}</h1>`) || !html.includes('<h2>How it works</h2>') ||
        !html.includes('<h2>Why use this tool</h2>') || !html.includes('<h2>Frequently asked questions</h2>') ||
        !html.includes('<h2>Related tools</h2>')) {
      throw new Error(`Client tool SEO HTML is missing required content: ${tool.slug}`);
    }
    const structuredDataScript = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i)?.[1];
    if (!structuredDataScript) throw new Error(`Missing structured data for client tool: ${tool.slug}`);
    const structuredData = JSON.parse(structuredDataScript);
    const faqPage = structuredData['@graph']?.find((entry: any) => entry['@type'] === 'FAQPage');
    if (!faqPage || faqPage.mainEntity.length < 4 || faqPage.mainEntity.length > 6) {
      throw new Error(`Client tool must have 4-6 structured FAQ entries: ${tool.slug}`);
    }
  }

  for (const htmlPath of collectHtmlFiles(outDir)) {
    const html = fs.readFileSync(htmlPath, 'utf-8');
    const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
    if (/404\s*-\s*Page Not Found/i.test(title)) {
      throw new Error(`Generated HTML contains a 404 title: ${htmlPath}`);
    }
  }
}

function writeStaticFiles() {
  // Prefer extracting asset paths from the built `dist/public` (first outDir).
  const preferredOut = outDirs[0];
  const preferredAssets = getAssetPaths(preferredOut);

  for (const outDir of outDirs) {
    ensureDir(outDir);
    removeStaleHtmlFiles(outDir);
    fs.rmSync(path.join(outDir, 'tools'), { recursive: true, force: true });
    ensureDir(path.join(outDir, 'tools'));
    // Inject SEO fallback into the built homepage index.html if needed
    patchHomepageHtml(outDir);

    // Use the preferred assets (hashed) for all generated pages so we don't
    // accidentally write fallback /assets/index.js/css into any output dir.
    const assets = preferredAssets;

    // Write robots.txt
    fs.writeFileSync(
      path.join(outDir, 'robots.txt'),
      `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`,
      'utf-8'
    );

    // Write sitemap.xml
    const editorialPages = getStaticPages();
    const clientToolSlugs = new Set(clientToolContent.map((tool) => tool.slug));
    const buildDate = new Date().toISOString().slice(0, 10);
    const articleDates = new Map(
      blogPosts.map((post) => [
        `/blog/${encodeURIComponent(post.slug)}`,
        dateOnly(post.updatedAt || post.publishedAt, buildDate),
      ]),
    );
    const sitemapItems = [
      { loc: `${siteUrl}/`, changefreq: 'weekly', lastmod: buildDate },
      { loc: `${siteUrl}/tools`, changefreq: 'weekly', lastmod: buildDate },
      { loc: `${siteUrl}/compare/ilovepdf-vs-smallpdf-vs-pdfkira`, changefreq: 'weekly', lastmod: buildDate },
      ...getCanonicalToolPaths().map((toolPath) => ({
        loc: `${siteUrl}${toolPath}`,
        changefreq: 'weekly' as const,
        lastmod: buildDate,
      })),
      ...editorialPages.map((page) => ({
        loc: `${siteUrl}${page.path}`,
        changefreq: 'monthly' as const,
        lastmod: articleDates.get(page.path) || buildDate,
      })),
      ...toolCategories.filter((category) => getAvailableToolsForCategory(category).length > 0).map((category) => ({
        loc: `${siteUrl}/categories/${category.id}`,
        changefreq: 'monthly' as const,
        lastmod: buildDate,
      })),
    ];

    const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapItems
      .map(
        (item) =>
          `  <url>\n    <loc>${escapeHtml(item.loc)}</loc>\n    <lastmod>${item.lastmod}</lastmod>\n    <changefreq>${item.changefreq}</changefreq>\n  </url>`,
      )
      .join('\n')}\n</urlset>`;

    fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemapXml, 'utf-8');
    // Write tools index page
    fs.writeFileSync(path.join(outDir, 'tools', 'index.html'), renderToolsIndexHtml(assets), 'utf-8');
    const comparisonDir = path.join(outDir, 'compare', 'ilovepdf-vs-smallpdf-vs-pdfkira');
    ensureDir(comparisonDir);
    fs.writeFileSync(path.join(comparisonDir, 'index.html'), renderComparisonPageHtml(assets), 'utf-8');

    for (const page of editorialPages) {
      const pagePath = path.join(outDir, page.path.replace(/^\//, ''), 'index.html');
      ensureDir(path.dirname(pagePath));
      fs.writeFileSync(pagePath, renderEditorialPageHtml(page, assets), 'utf-8');
    }

    for (const category of toolCategories.filter((entry) => getAvailableToolsForCategory(entry).length > 0)) {
      const categoryDir = path.join(outDir, 'categories', category.id);
      ensureDir(categoryDir);
      fs.writeFileSync(path.join(categoryDir, 'index.html'), renderCategoryPageHtml(category, assets), 'utf-8');
    }

    for (const tool of clientToolContent) {
      const toolDir = path.join(outDir, 'tools', tool.slug);
      ensureDir(toolDir);
      fs.writeFileSync(path.join(toolDir, 'index.html'), renderClientToolPageHtml(tool, assets), 'utf-8');
    }

    // Write individual tool pages
    for (const tool of tools.filter((entry) => !clientToolSlugs.has(entry.slug))) {
      const toolDir = path.join(outDir, 'tools', tool.slug);
      ensureDir(toolDir);
      fs.writeFileSync(path.join(toolDir, 'index.html'), renderToolPageHtml(tool, assets), 'utf-8');
    }

    for (const htmlFile of collectHtmlFiles(outDir)) {
      const html = fs.readFileSync(htmlFile, 'utf-8');
      const normalized = html.replace(/[ \t]+$/gm, '');
      if (normalized !== html) fs.writeFileSync(htmlFile, normalized, 'utf-8');
    }

    verifyGeneratedSeo(outDir, sitemapItems, outDir === preferredOut);

    console.log(`Generated static files in ${outDir}:`);
    console.log(`  - robots.txt`);
    console.log(`  - sitemap.xml (${sitemapItems.length} URLs)`);
    console.log(`  - tools/index.html`);
    console.log(`  - ${tools.length} tool pages`);
    console.log(`  - ${editorialPages.length} editorial pages`);
    console.log(`  - comparison page`);
  }

  for (const outDir of outDirs) {
    injectGoogleTagIntoAllHtmlFiles(outDir);
  }

  // After writing, verify every generated HTML references real asset files.
  const missingReferences: Array<{ html: string; asset: string }> = [];

  // Ensure secondary outDirs have the preferred assets available so their
  // generated HTML can reference the hashed files. Copy only missing files.
  const preferredAssetsDir = path.join(preferredOut, 'assets');
  if (fs.existsSync(preferredAssetsDir)) {
    for (const outDir of outDirs) {
      if (outDir === preferredOut) continue;
      const targetAssetsDir = path.join(outDir, 'assets');
      ensureDir(targetAssetsDir);
      try {
        const files = fs.readdirSync(preferredAssetsDir);
        for (const file of files) {
          const src = path.join(preferredAssetsDir, file);
          const dst = path.join(targetAssetsDir, file);
          if (!fs.existsSync(dst)) {
            fs.copyFileSync(src, dst);
          }
        }
      } catch (err) {
        console.warn(`Warning: failed to copy preferred assets to ${outDir}: ${String(err)}`);
      }
    }
  }

  for (const outDir of outDirs) {
    const htmlFiles = collectHtmlFiles(outDir);
    for (const htmlFile of htmlFiles) {
      const content = fs.readFileSync(htmlFile, 'utf-8');
      const assetRegex = /\/(assets\/[^"'\s>]+\.(?:js|css))/g;
      let m: RegExpExecArray | null;
      while ((m = assetRegex.exec(content))) {
        const assetPath = '/' + m[1];
        const assetOnDisk = path.join(outDir, assetPath.replace(/^\//, ''));
        if (!fs.existsSync(assetOnDisk)) {
          missingReferences.push({ html: htmlFile, asset: assetPath });
        }
      }
    }
  }

  if (missingReferences.length > 0) {
    console.error('ERROR: Missing asset files referenced by generated HTML:');
    for (const miss of missingReferences) {
      console.error(`  - HTML: ${miss.html} references missing asset: ${miss.asset}`);
    }
    console.error('\nBuild failed: missing assets referenced from generated static HTML.');
    process.exit(1);
  }

  // If multiple outDirs exist, warn if their asset filename sets differ.
  if (outDirs.length >= 2) {
    const [preferred, other] = outDirs;
    const preferredAssetsDir = path.join(preferred, 'assets');
    const otherAssetsDir = path.join(other, 'assets');
    if (fs.existsSync(preferredAssetsDir) && fs.existsSync(otherAssetsDir)) {
      const preferredFiles = new Set(fs.readdirSync(preferredAssetsDir));
      const otherFiles = new Set(fs.readdirSync(otherAssetsDir));
      const diffA = [...preferredFiles].filter((f) => !otherFiles.has(f));
      const diffB = [...otherFiles].filter((f) => !preferredFiles.has(f));
      if (diffA.length > 0 || diffB.length > 0) {
        console.warn('WARNING: Asset filename mismatch between outDirs:');
        if (diffA.length > 0) console.warn(`  - In ${preferred} only: ${diffA.join(', ')}`);
        if (diffB.length > 0) console.warn(`  - In ${other} only: ${diffB.join(', ')}`);
        console.warn('This may indicate inconsistent builds or stale assets; please investigate.');
      }
    }
  }

}

writeStaticFiles();
console.log('Done! Static files generated with React SPA bundles.');
