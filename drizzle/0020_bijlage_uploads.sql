CREATE TABLE "bijlage_stukken" (
	"upload_id" uuid NOT NULL,
	"volgnummer" integer NOT NULL,
	"inhoud" "bytea" NOT NULL,
	CONSTRAINT "bijlage_stukken_upload_id_volgnummer_pk" PRIMARY KEY("upload_id","volgnummer")
);
--> statement-breakpoint
CREATE TABLE "bijlage_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gebruiker_id" text NOT NULL,
	"naam" text NOT NULL,
	"grootte" integer NOT NULL,
	"aangemaakt_op" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bijlage_stukken" ADD CONSTRAINT "bijlage_stukken_upload_id_bijlage_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."bijlage_uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bijlage_uploads_gebruiker_idx" ON "bijlage_uploads" USING btree ("gebruiker_id","aangemaakt_op");