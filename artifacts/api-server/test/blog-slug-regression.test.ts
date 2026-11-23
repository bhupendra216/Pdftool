import test from "node:test";
import assert from "node:assert/strict";

import { blogSlugRedirects, findBlogPost } from "../src/lib/content.ts";

test("legacy blog slugs resolve directly to current blog posts", () => {
  for (const [oldSlug, newSlug] of Object.entries(blogSlugRedirects)) {
    assert.equal(findBlogPost(oldSlug)?.slug, newSlug);
    assert.ok(findBlogPost(newSlug), `${oldSlug} should resolve to an existing post`);
  }
});
