// Command aid-db-migrate applies pending versioned SQL before deploying the Railway API.
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"aid-updater/internal/config"
	"aid-updater/internal/dbexec"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, 15*time.Minute)
	defer cancel()
	if err := run(ctx); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context) error {
	port, err := strconv.Atoi(envOr("DB_PORT", "3306"))
	if err != nil || port < 1 || port > 65535 {
		return fmt.Errorf("DB_PORT must be a valid TCP port")
	}
	db := config.Database{
		Host:     strings.TrimSpace(os.Getenv("DB_HOST")),
		Port:     port,
		Name:     envOr("DB_NAME", "aid"),
		User:     envOr("DB_USERNAME", "aid"),
		Password: os.Getenv("DB_PASSWORD"),
	}
	if db.Host == "" || db.Password == "" {
		return fmt.Errorf("DB_HOST and DB_PASSWORD are required for database migration")
	}
	baseline := envOr("AID_SQL_BASELINE_VERSION", "3.0.3")
	count, err := dbexec.MigrateDeployment(ctx, db, envOr("AID_SQL_DIR", "/app/sql"), baseline)
	if err != nil {
		return fmt.Errorf("database migration failed: %w", err)
	}
	log.Printf("Database migrations complete (baseline %s, applied %d)", baseline, count)
	return nil
}

func envOr(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}
