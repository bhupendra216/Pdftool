import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blogSlugRedirects } from '../artifacts/api-server/src/lib/content';

type RedirectRule = {
  source: string;
  destination: string;
  statusCode?: number;
  has?: Array<{ type: string; value: string }>;
};

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'vercel.json'), 'utf8')) as {
  trailingSlash?: boolean;
  redirects: RedirectRule[];
};

assert.equal(config.trailingSlash, false, 'Vercel must use canonical slashless routes.');

const rules = config.redirects;
const datedRedirects = Object.entries(blogSlugRedirects)
  .filter(([oldSlug]) => /^2026-\d{2}-\d{2}-/.test(oldSlug));
assert.equal(datedRedirects.length, 35, 'Expected one legacy redirect for each dated blog slug.');

const wwwRedirectIndex = rules.findIndex((rule) =>
  rule.has?.some(({ type, value }) => type === 'host' && value === 'www.pdfkira.com'),
);
assert.notEqual(wwwRedirectIndex, -1, 'Expected the canonical www redirect.');

function resolveConfiguredRedirect(pathname: string, hostname: string) {
  const blogRule = rules.find((rule) => {
    const match = /^\/blog\/([^/]+)\{\/\}$/.exec(rule.source);
    if (!match) return false;
    const basePath = `/blog/${match[1]}`;
    return pathname === basePath || pathname === `${basePath}/`;
  });
  if (blogRule) return { status: blogRule.statusCode, location: blogRule.destination };

  const wwwRule = rules.find((rule) =>
    rule.has?.some(({ type, value }) => type === 'host' && value === hostname),
  );
  if (wwwRule) {
    return {
      status: wwwRule.statusCode,
      location: `https://${wwwRule.destination.split('/').slice(2).join('/')}${pathname}`,
    };
  }
  return undefined;
}

for (const [oldSlug, newSlug] of datedRedirects) {
  const expectedSource = `/blog/${oldSlug}{/}`;
  const rule = rules.find((candidate) => candidate.source === expectedSource);
  assert.ok(rule, `Missing explicit redirect rule for ${oldSlug}.`);
  assert.equal(rule.statusCode, 301, `Expected a permanent 301 for ${oldSlug}.`);
  assert.equal(rule.destination, `https://pdfkira.com/blog/${newSlug}`);

  for (const pathname of [`/blog/${oldSlug}`, `/blog/${oldSlug}/`]) {
    for (const hostname of ['pdfkira.com', 'www.pdfkira.com']) {
      const response = resolveConfiguredRedirect(pathname, hostname);
      assert.deepEqual(response, {
        status: 301,
        location: `https://pdfkira.com/blog/${newSlug}`,
      }, `Expected a one-hop 301 for https://${hostname}${pathname}.`);
      assert.equal(
        rules.some((candidate) => candidate.source === `/blog/${newSlug}{/}`),
        false,
        `Redirect destination must not chain for ${oldSlug}.`,
      );
    }
  }
}

const aliasRedirects = Object.entries(blogSlugRedirects).filter(([slug]) =>
  !/^2026-\d{2}-\d{2}-/.test(slug),
);

for (const [alias, newSlug] of aliasRedirects) {
  const rule = rules.find((candidate) => candidate.source === `/blog/${alias}{/}`);
  assert.ok(rule, `Missing compatibility redirect for ${alias}.`);
  assert.equal(rule.statusCode, 301);
  assert.equal(rule.destination, `https://pdfkira.com/blog/${newSlug}`);

  for (const pathname of [`/blog/${alias}`, `/blog/${alias}/`]) {
    for (const hostname of ['pdfkira.com', 'www.pdfkira.com']) {
      assert.deepEqual(resolveConfiguredRedirect(pathname, hostname), {
        status: 301,
        location: `https://pdfkira.com/blog/${newSlug}`,
      }, `Expected a one-hop compatibility redirect for https://${hostname}${pathname}.`);
    }
  }
}

console.log(`Vercel redirect configuration passed: ${datedRedirects.length} dated URLs and ${aliasRedirects.length} compatibility aliases return direct 301s.`);
