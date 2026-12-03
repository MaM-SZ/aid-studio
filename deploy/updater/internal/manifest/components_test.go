package manifest

import (
	"strings"
	"testing"
)

func selectiveManifest() *Manifest {
	return &Manifest{
		ProductVersion: "3.80.4",
		ComponentRelease: &ComponentRelease{
			Baseline: "3.80.0", Previous: "3.80.3",
			Changes: map[string]bool{
				ComponentWeb: false, ComponentAdmin: false, ComponentServer: false,
				ComponentSQL: true, ComponentUpdater: false, ComponentDeployment: false,
			},
			Revisions: map[string]string{
				ComponentWeb: "3.80.2", ComponentAdmin: "3.80.0", ComponentServer: "3.80.1",
				ComponentSQL: "3.80.4", ComponentUpdater: "3.80.0", ComponentDeployment: "3.80.0",
			},
			Migrations: map[string]string{
				"v3.80.1.sql": strings.Repeat("1", 64),
				"v3.80.4.sql": strings.Repeat("4", 64),
			},
			MigrationSources: []string{"https://example.org/sql/{file}"},
		},
	}
}

func TestSelectiveUpgradeUsesCumulativeRevisions(t *testing.T) {
	release := selectiveManifest()
	for _, tc := range []struct {
		from, buildScope string
		sqlFiles         int
	}{
		{"3.80.3", "", 1},
		{"3.80.1", "web", 1},
		{"3.80.0", "web,server", 2},
	} {
		t.Run(tc.from, func(t *testing.T) {
			scope, err := release.UpgradeComponents(tc.from, release.ProductVersion)
			if err != nil || BuildScope(scope) != tc.buildScope || !scope[ComponentSQL] || scope[ComponentUpdater] {
				t.Fatalf("unexpected scope %v: %v", scope, err)
			}
			sql, err := release.UpgradeMigrations(tc.from, release.ProductVersion)
			if err != nil || len(sql) != tc.sqlFiles {
				t.Fatalf("unexpected migrations %v: %v", sql, err)
			}
		})
	}
	if scope, err := release.UpgradeComponents("3.79.0", release.ProductVersion); err != nil || scope != nil {
		t.Fatalf("legacy baseline needs the full compatibility path: %v %v", scope, err)
	}
	if _, err := release.UpgradeComponents(release.ProductVersion, release.ProductVersion); err == nil {
		t.Fatal("same-version replay was accepted")
	}
}

func TestSelectiveUpgradeRejectsInvalidRelease(t *testing.T) {
	for _, change := range []func(*ComponentRelease){
		func(r *ComponentRelease) { r.Changes[ComponentServer] = true },
		func(r *ComponentRelease) { delete(r.Migrations, "v3.80.4.sql") },
		func(r *ComponentRelease) { r.Migrations["../v3.80.3.sql"] = strings.Repeat("1", 64) },
		func(r *ComponentRelease) { r.MigrationSources = []string{"http://example.org/sql/{file}"} },
	} {
		release := selectiveManifest()
		change(release.ComponentRelease)
		if _, err := release.UpgradeComponents("3.80.0", release.ProductVersion); err == nil {
			t.Fatal("invalid signed plan was accepted")
		}
	}
}
