-- AlterTable
ALTER TABLE "CrawlRun" ADD COLUMN "pagesCached" INTEGER;
ALTER TABLE "CrawlRun" ADD COLUMN "pagesDiscovered" INTEGER;
ALTER TABLE "CrawlRun" ADD COLUMN "pagesExtracted" INTEGER;
ALTER TABLE "CrawlRun" ADD COLUMN "pagesSummarized" INTEGER;
ALTER TABLE "CrawlRun" ADD COLUMN "pagesTotal" INTEGER;
