/*
  Warnings:

  - You are about to drop the column `pagesCached` on the `CrawlRun` table. All the data in the column will be lost.
  - You are about to drop the column `pagesDiscovered` on the `CrawlRun` table. All the data in the column will be lost.
  - You are about to drop the column `pagesExtracted` on the `CrawlRun` table. All the data in the column will be lost.
  - You are about to drop the column `pagesSummarized` on the `CrawlRun` table. All the data in the column will be lost.
  - You are about to drop the column `pagesTotal` on the `CrawlRun` table. All the data in the column will be lost.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CrawlRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "siteId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "stage" TEXT,
    "error" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    CONSTRAINT "CrawlRun_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CrawlRun" ("error", "finishedAt", "id", "siteId", "stage", "startedAt", "status") SELECT "error", "finishedAt", "id", "siteId", "stage", "startedAt", "status" FROM "CrawlRun";
DROP TABLE "CrawlRun";
ALTER TABLE "new_CrawlRun" RENAME TO "CrawlRun";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
