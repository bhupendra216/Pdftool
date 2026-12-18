import { execFileSync } from "node:child_process";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentPostsDirectory = path.join(root, "artifacts/pdf-tools/content/posts");
const outputPath = path.join(root, "docs/all-blogs.md");

const extraction = `
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { blogPosts } from "../artifacts/api-server/src/lib/content.ts";
import { prepareBlogPostBody } from "../artifacts/pdf-tools/src/lib/blog-content.ts";

const sourceDirectory = path.resolve(process.cwd(), "../artifacts/pdf-tools/content/posts");
const sources = readdirSync(sourceDirectory)
  .filter((file) => /\\.(?:md|mdx)$/i.test(file))
  .map((file) => {
    const slug = file.replace(/\\.(?:md|mdx)$/i, "");
    const post = blogPosts.find((candidate) => candidate.slug === slug);
    const raw = readFileSync(path.join(sourceDirectory, file), "utf8");
    return {
      file,
      slug,
      raw,
      renderedBody: post ? prepareBlogPostBody(raw, post.title) : null,
    };
  });

console.log(JSON.stringify({
  posts: blogPosts.map((post) => ({
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    category: post.category,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    author: post.author,
    tags: post.tags,
    content: prepareBlogPostBody(post.content, post.title),
  })),
  sources,
}));
`;

function readBlogData() {
  const json = execFileSync(
    "pnpm",
    ["--dir", "scripts", "exec", "tsx", "--eval", extraction],
    {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const { posts, sources } = JSON.parse(json);

  if (!Array.isArray(posts) || posts.some((post) => !post.slug || !post.title || !post.content)) {
    throw new Error("The active blog catalog returned an incomplete post.");
  }

  if (new Set(posts.map((post) => post.slug)).size !== posts.length) {
    throw new Error("The active blog catalog contains duplicate slugs.");
  }

  return { posts, sources };
}

async function findMarkdownPosts(directory, relativeDirectory = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = [];

  for (const entry of entries) {
    const relativePath = path.join(relativeDirectory, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      paths.push(...await findMarkdownPosts(absolutePath, relativePath));
    } else if (/\.(?:md|mdx)$/i.test(entry.name)) {
      paths.push(relativePath);
    }
  }

  return paths;
}

function anchorFor(title, usedAnchors) {
  const base = title
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
  let anchor = base;
  let suffix = 1;
  while (usedAnchors.has(anchor)) {
    anchor = `${base}-${suffix}`;
    suffix += 1;
  }
  usedAnchors.add(anchor);
  return anchor;
}

function metadataLines(post) {
  const lines = [
    `- **Slug:** \`${post.slug}\``,
    `- **URL:** https://pdfkira.com/blog/${post.slug}`,
  ];

  if (post.publishedAt) lines.push(`- **Date:** ${post.publishedAt}`);
  if (post.updatedAt) lines.push(`- **Updated:** ${post.updatedAt}`);
  if (post.author) lines.push(`- **Author:** ${post.author}`);
  if (post.category) lines.push(`- **Category:** ${post.category}`);
  if (Array.isArray(post.tags) && post.tags.length) {
    lines.push(`- **Tags:** ${post.tags.join(", ")}`);
  }

  const description = post.excerpt;
  if (description) lines.push(`- **Meta description:** ${description}`);

  return lines;
}

function parseSourceMarkdown(source) {
  const frontMatter = source.raw.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  const metadata = {};

  if (frontMatter) {
    for (const line of frontMatter[1].split(/\r?\n/)) {
      const field = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
      if (!field) continue;

      let value = field[2].trim();
      if (value.startsWith('"') && value.endsWith('"')) {
        try {
          value = JSON.parse(value);
        } catch {
          value = value.slice(1, -1);
        }
      } else if (value.startsWith("'") && value.endsWith("'")) {
        value = value.slice(1, -1);
      }
      metadata[field[1]] = value;
    }
  }

  return {
    ...source,
    metadata,
    body: frontMatter ? source.raw.slice(frontMatter[0].length) : source.raw,
  };
}

function sourceMetadataLines(source) {
  const { metadata } = source;
  const lines = [
    `- **Slug:** \`${source.slug}\``,
    `- **URL:** https://pdfkira.com/blog/${source.slug} (same slug as the active post; source status is unconfirmed)`,
  ];

  if (metadata.publishedAt) lines.push(`- **Date:** ${metadata.publishedAt}`);
  if (metadata.author) lines.push(`- **Author:** ${metadata.author}`);
  if (metadata.category) lines.push(`- **Category:** ${metadata.category}`);
  if (metadata.tags) lines.push(`- **Tags:** ${metadata.tags}`);
  if (metadata.description) lines.push(`- **Meta description:** ${metadata.description}`);

  return lines;
}

async function main() {
  const { posts, sources } = readBlogData();
  const sourceMarkdownPaths = await findMarkdownPosts(contentPostsDirectory);
  const activeSlugs = new Set(posts.map((post) => post.slug));
  const sourceSlugs = new Set(sourceMarkdownPaths.map((file) => file.replace(/\.(?:md|mdx)$/i, "")));
  const postsBySlug = new Map(posts.map((post) => [post.slug, post]));
  const sourceByFile = new Map(sources.map((source) => [source.file, source]));
  const parsedSources = sourceMarkdownPaths.map((file) => {
    const source = sourceByFile.get(path.basename(file));
    if (!source) throw new Error(`Could not load Markdown source ${file}.`);
    return parseSourceMarkdown(source);
  });
  const alternateSources = parsedSources.filter((source) => {
    const activePost = postsBySlug.get(source.slug);
    return !activePost || source.renderedBody !== activePost.content;
  });
  const unlistedSources = alternateSources.filter((source) => !activeSlugs.has(source.slug));
  const catalogOnlyPosts = posts.filter((post) => !sourceSlugs.has(post.slug));
  const anchors = new Set();
  const tableOfContents = posts.map((post) => (
    `- [${post.title.replaceAll("[", "\\[").replaceAll("]", "\\]")}](#${anchorFor(post.title, anchors)})`
  ));

  const sections = posts.map((post) => [
    `## ${post.title}`,
    "",
    ...metadataLines(post),
    "",
    post.content.trim(),
  ].join("\n"));

  const hiddenSection = [
    "## Unpublished, hidden, or alternate Markdown source posts",
    "",
    "The live blog routes use the catalog in `artifacts/api-server/src/lib/content.ts`. Markdown files below have no separate active route; where a slug matches a live post but its rendered body differs, the complete source copy is included here rather than treated as the published text. The repository does not establish whether these are drafts or stale copies.",
    "",
    ...(alternateSources.length
      ? alternateSources.flatMap((source, index) => [
          `### ${source.metadata.title || source.slug} — \`${source.file}\``,
          "",
          ...sourceMetadataLines(source),
          "",
          source.body.trimEnd(),
          ...(index < alternateSources.length - 1 ? ["", "---", ""] : []),
        ])
      : ["No unpublished, hidden, or differing Markdown source posts were found."]),
    ...(catalogOnlyPosts.length
      ? [
          "",
          "Active catalog posts without a matching Markdown file:",
          ...catalogOnlyPosts.map((post) => `- \`${post.slug}\` — defined in the TypeScript blog catalog.`),
        ]
      : []),
  ].join("\n");

  const markdown = [
    "# All PDFKira Blog Posts",
    "",
    `Total blogs: **${posts.length}**`,
    "",
    "## Table of Contents",
    "",
    ...tableOfContents,
    "",
    "---",
    "",
    ...sections.flatMap((section, index) => index === 0 ? [section, "", "---", ""] : [section, "", "---", ""]),
    hiddenSection,
    "",
  ].join("\n");

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, markdown, "utf8");
  console.log(`Exported ${posts.length} blog posts to ${path.relative(root, outputPath)}.`);
  console.log(`Included ${alternateSources.length} full alternate Markdown source copy/copies at the end.`);
  console.log(`Found ${unlistedSources.length} Markdown source slug(s) not present in the active catalog.`);
}

main().catch((error) => {
  console.error("Could not export blog posts:", error);
  process.exitCode = 1;
});
