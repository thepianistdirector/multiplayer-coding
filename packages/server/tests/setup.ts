// Server tests run on PostgreSQL and empty its tables, so they only ever use TEST_PG_URL.
process.env.TEST_PG = '1';
process.env.TEST_PG_URL ??= 'postgres://postgres:postgres@localhost:5432/tanduna_test';
// The app and service connections prefer these, which would send writes outside the test database.
delete process.env.APP_DATABASE_URL;
delete process.env.SERVICE_DATABASE_URL;
