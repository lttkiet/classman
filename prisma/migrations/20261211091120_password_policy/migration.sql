-- AlterTable
ALTER TABLE "Center" ADD COLUMN     "passwordMinLength" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "passwordRequireLowercase" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordRequireNumber" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordRequireSpecial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordRequireUppercase" BOOLEAN NOT NULL DEFAULT false;
