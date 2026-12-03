package manifest

import (
	"encoding/hex"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

const (
	ComponentWeb        = "web"
	ComponentAdmin      = "admin"
	ComponentServer     = "server"
	ComponentSQL        = "sql"
	ComponentUpdater    = "updater"
	ComponentDeployment = "deployment"
)

var releaseComponents = [...]string{
	ComponentWeb, ComponentAdmin, ComponentServer, ComponentSQL,
	ComponentUpdater, ComponentDeployment,
}

var stableVersionPattern = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)

// ComponentRelease is signed alongside the product version. Each revision is
// the product release in which that component last changed.
type ComponentRelease struct {
	Baseline         string            `json:"baselineProductVersion"`
	Previous         string            `json:"previousProductVersion"`
	Changes          map[string]bool   `json:"changes"`
	Revisions        map[string]string `json:"revisions"`
	MigrationSources []string          `json:"migrationSources,omitempty"`
	Migrations       map[string]string `json:"migrations"`
}

// UpgradeComponents calculates the actual scope for a particular installation.
// nil denotes the existing full-package compatibility path.
func (m *Manifest) UpgradeComponents(installed, target string) (map[string]bool, error) {
	if m.ProductVersion != target || m.ComponentRelease == nil {
		return nil, nil
	}
	release := m.ComponentRelease
	if err := release.validate(target); err != nil {
		return nil, err
	}
	if m.MinimumVersion != "" {
		relation, err := compareStableVersions(installed, m.MinimumVersion)
		if err == nil && relation < 0 {
			return nil, fmt.Errorf("当前版本 %s 低于最低直升版本 %s", installed, m.MinimumVersion)
		}
	}
	current, err := compareStableVersions(installed, release.Baseline)
	if err != nil || current < 0 {
		return nil, nil
	}
	order, err := compareStableVersions(installed, target)
	if err != nil || order >= 0 {
		return nil, fmt.Errorf("按需升级需要递增的产品版本: %s → %s", installed, target)
	}
	components := make(map[string]bool, len(releaseComponents))
	for _, component := range releaseComponents {
		// Revision bounds and syntax were checked by validate.
		changed, _ := compareStableVersions(release.Revisions[component], installed)
		components[component] = changed > 0
	}
	return components, nil
}

// UpgradeMigrations returns signed SQL digests for the exact upgrade range.
func (m *Manifest) UpgradeMigrations(installed, target string) (map[string]string, error) {
	components, err := m.UpgradeComponents(installed, target)
	if err != nil || components == nil {
		return nil, err
	}
	migrations := make(map[string]string)
	for name, digest := range m.ComponentRelease.Migrations {
		version := strings.TrimSuffix(strings.TrimPrefix(name, "v"), ".sql")
		if newer, _ := compareStableVersions(version, installed); newer > 0 {
			migrations[name] = strings.ToLower(digest)
		}
	}
	if components[ComponentSQL] != (len(migrations) != 0) {
		return nil, fmt.Errorf("签名清单的 SQL 更新项与迁移范围不一致")
	}
	return migrations, nil
}

// BuildScope encodes the set accepted by the signed remote source builder.
func BuildScope(components map[string]bool) string {
	var scope []string
	for _, name := range []string{ComponentWeb, ComponentAdmin, ComponentServer, ComponentDeployment} {
		if components[name] {
			scope = append(scope, name)
		}
	}
	return strings.Join(scope, ",")
}

func (r *ComponentRelease) validate(target string) error {
	prior, err := compareStableVersions(r.Previous, target)
	if err != nil || prior >= 0 {
		return fmt.Errorf("按需清单的上一产品版本非法: %q", r.Previous)
	}
	baseline, err := compareStableVersions(r.Baseline, r.Previous)
	if err != nil || baseline > 0 {
		return fmt.Errorf("按需清单的兼容基线非法: %q", r.Baseline)
	}
	if len(r.Changes) != len(releaseComponents) || len(r.Revisions) != len(releaseComponents) || r.Migrations == nil {
		return fmt.Errorf("按需清单缺少组件标记、变更版本或迁移摘要")
	}
	changed := false
	for _, name := range releaseComponents {
		flag, exists := r.Changes[name]
		revision := r.Revisions[name]
		relative, err := compareStableVersions(revision, r.Previous)
		if !exists || err != nil || flag != (revision == target) || (!flag && relative > 0) {
			return fmt.Errorf("按需清单的 %s 标记与变更版本不一致", name)
		}
		changed = changed || flag
	}
	if !changed {
		return fmt.Errorf("按需清单没有实际变更")
	}
	if len(r.Migrations) != 0 && len(r.MigrationSources) == 0 {
		return fmt.Errorf("按需清单缺少迁移文件下载地址")
	}
	for _, source := range r.MigrationSources {
		if strings.Count(source, "{file}") != 1 || !isSecureURL(strings.Replace(source, "{file}", "v0.0.0.sql", 1)) {
			return fmt.Errorf("按需清单的迁移文件下载地址非法")
		}
	}
	latestMigration := ""
	for name, digest := range r.Migrations {
		version := strings.TrimSuffix(strings.TrimPrefix(name, "v"), ".sql")
		order, err := compareStableVersions(version, target)
		decoded, hexErr := hex.DecodeString(digest)
		if name != "v"+version+".sql" || err != nil || order > 0 || hexErr != nil || len(decoded) != 32 {
			return fmt.Errorf("按需清单的迁移记录非法: %q", name)
		}
		if latestMigration == "" {
			latestMigration = version
		} else if newer, _ := compareStableVersions(version, latestMigration); newer > 0 {
			latestMigration = version
		}
	}
	sqlRevision, _ := compareStableVersions(r.Revisions[ComponentSQL], r.Baseline)
	if sqlRevision > 0 && latestMigration != r.Revisions[ComponentSQL] {
		return fmt.Errorf("按需清单的 SQL 变更版本缺少对应的迁移")
	}
	return nil
}

func compareStableVersions(left, right string) (int, error) {
	a := stableVersionPattern.FindStringSubmatch(left)
	b := stableVersionPattern.FindStringSubmatch(right)
	if a == nil || b == nil {
		return 0, fmt.Errorf("无法比较正式版本 %q 和 %q", left, right)
	}
	for i := 1; i <= 3; i++ {
		x, xErr := strconv.ParseUint(a[i], 10, 64)
		y, yErr := strconv.ParseUint(b[i], 10, 64)
		if xErr != nil || yErr != nil {
			return 0, fmt.Errorf("版本数字超出范围")
		}
		if x < y {
			return -1, nil
		}
		if x > y {
			return 1, nil
		}
	}
	return 0, nil
}
