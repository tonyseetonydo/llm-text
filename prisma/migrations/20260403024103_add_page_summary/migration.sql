-- CreateTable
CREATE TABLE "PageSummary" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canonicalUrl" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "summaryModel" TEXT NOT NULL,
    "summaryPromptVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "PageSummary_canonicalUrl_contentHash_key" ON "PageSummary"("canonicalUrl", "contentHash");
