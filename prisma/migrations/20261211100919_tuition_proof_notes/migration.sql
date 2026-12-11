-- AlterTable
ALTER TABLE "Grade" ADD COLUMN     "tuitionAmount" INTEGER,
ADD COLUMN     "tuitionCredits" INTEGER,
ADD COLUMN     "tuitionPeriodType" TEXT,
ADD COLUMN     "tuitionType" "TuitionType";

-- AlterTable
ALTER TABLE "LessonNote" ALTER COLUMN "visibility" SET DEFAULT 'SHARED';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "proofContentType" TEXT,
ADD COLUMN     "proofData" BYTEA,
ADD COLUMN     "proofFileName" TEXT;

-- AlterTable
ALTER TABLE "TeachingGroup" ADD COLUMN     "tuitionAmount" INTEGER,
ADD COLUMN     "tuitionCredits" INTEGER,
ADD COLUMN     "tuitionPeriodType" TEXT,
ADD COLUMN     "tuitionType" "TuitionType";
