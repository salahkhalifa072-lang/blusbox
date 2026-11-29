CREATE TABLE "verwijderde_bestellingen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ordernummer" text NOT NULL,
	"factuurnummer" text,
	"totaal_incl_btw_centen" integer NOT NULL,
	"status" text NOT NULL,
	"geplaatst_op" timestamp with time zone NOT NULL,
	"verwijderd_door" text NOT NULL,
	"verwijderd_op" timestamp with time zone DEFAULT now() NOT NULL
);
