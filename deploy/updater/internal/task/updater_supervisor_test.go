package task

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestUpdaterSupervisorRestoresAfterStartupFailure(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the deployed supervisor runs on Linux")
	}
	for _, tc := range []struct {
		name, next string
	}{
		{"exits", "#!/bin/sh\nexit 42\n"},
		{"times out", "#!/bin/sh\nexec sleep 30\n"},
		{"cannot execute", "invalid executable\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			h := updaterHandoff{binary: filepath.Join(root, "aid-updater")}
			old := []byte("#!/bin/sh\nexec sleep 30\n")
			for path, data := range map[string][]byte{h.binary: old, h.candidate(): []byte(tc.next), h.pending(): []byte("handoff-fixture")} {
				if err := os.WriteFile(path, data, 0o755); err != nil {
					t.Fatal(err)
				}
			}
			ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
			defer cancel()
			if err := superviseUpdater(ctx, h, "unused", 60*time.Millisecond); err != nil {
				t.Fatal(err)
			}
			got, err := os.ReadFile(h.binary)
			if err != nil || string(got) != string(old) {
				t.Fatalf("previous updater not restored: %q (%v)", got, err)
			}
			for _, path := range []string{h.candidate(), h.previous(), h.pending(), h.ready()} {
				if _, err := os.Stat(path); !os.IsNotExist(err) {
					t.Fatalf("handoff residue %s: %v", path, err)
				}
			}
		})
	}
}
