ALTER TABLE "contactantwoorden" ADD COLUMN "richting" text DEFAULT 'uit' NOT NULL;--> statement-breakpoint
ALTER TABLE "contactantwoorden" ADD COLUMN "extern_id" text;--> statement-breakpoint
ALTER TABLE "contactberichten" ADD COLUMN "laatste_reactie_op" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contactantwoorden" ADD CONSTRAINT "contactantwoorden_extern_id_unique" UNIQUE("extern_id");