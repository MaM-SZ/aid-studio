package dbexec

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"sort"
	"strconv"

	"aid-updater/internal/config"
)

// PlanDeploymentMigrations selects versioned migrations above the installed baseline.
func PlanDeploymentMigrations(dir, baseline string) ([]string, error) {
	source := parseMigrationScriptVersion("v" + baseline + ".sql")
	if !source.valid {
		return nil, fmt.Errorf("invalid database baseline: %q", baseline)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var scripts []string
	for _, entry := range entries {
		version := parseMigrationScriptVersion(entry.Name())
		if entry.Type().IsRegular() && version.valid && migrationVersionLess(source, version) {
			scripts = append(scripts, entry.Name())
		}
	}
	sort.Slice(scripts, func(i, j int) bool { return migrationScriptLess(scripts[i], scripts[j]) })
	return scripts, nil
}

// MigrateDeployment serializes concurrent deploys for the same database before reading history.
func MigrateDeployment(ctx context.Context, db config.Database, dir, baseline string) (int, error) {
	scripts, err := PlanDeploymentMigrations(dir, baseline)
	if err != nil || len(scripts) == 0 {
		return 0, err
	}

	lockCtx, stopLock := context.WithCancel(ctx)
	defer stopLock()
	// Keep the MySQL session (and its named lock) open while the updater's mysql calls run.
	// Leave the connection idle between statements so closing the client releases the lock.
	const lockSQL = "SELECT GET_LOCK(SHA2(CONCAT('aid_schema_history:', DATABASE()), 256), 60);\n"
	cmd := buildDBCommandContext(lockCtx, db, "mysql",
		"--host", db.Host, "--port", strconv.Itoa(db.Port), "--user", db.User,
		"--connect-timeout=10", "--skip-reconnect", "--batch", "--skip-column-names", "--unbuffered",
		db.Name)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return 0, err
	}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return 0, err
	}
	defer stdin.Close()
	if err := cmd.Start(); err != nil {
		return 0, fmt.Errorf("start mysql migration lock session: %w", err)
	}
	if _, err := io.WriteString(stdin, lockSQL); err != nil {
		stopLock()
		_ = cmd.Wait()
		return 0, fmt.Errorf("request database migration lock: %w", err)
	}
	reader := bufio.NewReader(stdout)
	result, err := reader.ReadString('\n')
	if err != nil || result != "1\n" {
		stopLock()
		_ = cmd.Wait()
		if stderr.Len() != 0 {
			return 0, fmt.Errorf("acquire database migration lock: %s", bytes.TrimSpace(stderr.Bytes()))
		}
		return 0, fmt.Errorf("could not acquire database migration lock")
	}

	migrationCtx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	lockFinished := make(chan struct{})
	go func() {
		defer close(lockFinished)
		_, _ = io.Copy(io.Discard, reader)
		_ = cmd.Wait()
		if lockCtx.Err() == nil {
			cancel(fmt.Errorf("database migration lock session ended unexpectedly"))
		}
	}()

	count, migrateErr := executeMigrations(migrationCtx, db, dir, scripts)
	stopLock()
	<-lockFinished
	if cause := context.Cause(migrationCtx); cause != nil {
		return count, cause
	}
	return count, migrateErr
}
