ALTER TABLE "reviews" ADD COLUMN "bill_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_bill_uq" ON "reviews" USING btree ("bill_id") WHERE "reviews"."bill_id" is not null;