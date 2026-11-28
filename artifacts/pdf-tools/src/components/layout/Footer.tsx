import { Link } from "wouter";
import { getToolPath } from "../../../../api-server/src/lib/content";
import { BrandMark } from "@/components/brand/BrandMark";

export function Footer() {
  return (
    <footer className="border-t border-border/40 bg-card py-12 md:py-16 mt-auto">
      <div className="container mx-auto px-4 md:px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 md:gap-12">
          <div className="md:col-span-1">
            <Link href="/" className="mb-4 inline-flex items-center transition-opacity hover:opacity-80">
              <BrandMark logoClassName="h-11 w-11" wordmarkClassName="text-base" />
            </Link>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Premium, fast, and secure document tools for modern professionals.
              No clutter, no ads, just tools that work.
            </p>
          </div>

          <div>
            <h3 className="font-semibold mb-4 text-foreground">Product</h3>
            <ul className="space-y-3">
              <li><Link href="/tools" className="text-sm text-muted-foreground hover:text-primary transition-colors">All Tools</Link></li>
              <li><Link href={getToolPath("pdf-to-markdown")} className="text-sm text-muted-foreground hover:text-primary transition-colors">PDF to Markdown</Link></li>
              <li><Link href={getToolPath("add-page-numbers")} className="text-sm text-muted-foreground hover:text-primary transition-colors">Add Page Numbers</Link></li>
              <li><Link href={getToolPath("image-converter")} className="text-sm text-muted-foreground hover:text-primary transition-colors">Image Converter</Link></li>
              <li><Link href={getToolPath("qr-code-generator")} className="text-sm text-muted-foreground hover:text-primary transition-colors">QR Code Generator</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4 text-foreground">Company</h3>
            <ul className="space-y-3">
              <li><Link href="/about" className="text-sm text-muted-foreground hover:text-primary transition-colors">About Us</Link></li>
              <li><Link href="/blog" className="text-sm text-muted-foreground hover:text-primary transition-colors">Blog</Link></li>
              <li><Link href="/ai-jobs" className="text-sm text-muted-foreground hover:text-primary transition-colors">AI Jobs</Link></li>
              <li><Link href="/contact" className="text-sm text-muted-foreground hover:text-primary transition-colors">Contact</Link></li>
              <li><Link href="/reviews" className="text-sm text-muted-foreground hover:text-primary transition-colors">Reviews</Link></li>
              <li><Link href="/compare/ilovepdf-vs-smallpdf-vs-pdfkira" className="text-sm text-muted-foreground hover:text-primary transition-colors">Compare</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4 text-foreground">Legal</h3>
            <ul className="space-y-3">
              <li><Link href="/privacy" className="text-sm text-muted-foreground hover:text-primary transition-colors">Privacy Policy</Link></li>
              <li><Link href="/terms" className="text-sm text-muted-foreground hover:text-primary transition-colors">Terms of Service</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-border flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            &copy; {new Date().getFullYear()} PDFKira. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
