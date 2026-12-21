/** Test-only values. `TZ` differs from the clinic's zone on purpose, to catch code that uses the server's clock zone. */
process.env.TZ = "America/New_York";
process.env.APP_URL = "http://localhost:3000";
process.env.APP_SECRET = Buffer.alloc(32, 7).toString("base64");
process.env.DATABASE_URL ??= "postgres://unused";
