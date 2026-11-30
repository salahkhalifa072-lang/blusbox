CREATE TABLE "afreken_tellingen" (
	"dag" date NOT NULL,
	"stap" text NOT NULL,
	"aantal" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "afreken_tellingen_dag_stap_pk" PRIMARY KEY("dag","stap")
);
