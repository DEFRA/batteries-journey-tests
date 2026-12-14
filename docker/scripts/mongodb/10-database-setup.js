/**
 * Mongodb init script for the docker-compose mongo instance. It runs before the
 * replica set has a primary (the set is started by the health check in
 * compose.yml), so it must not write. Add test data in a spec's set-up instead.
 */
