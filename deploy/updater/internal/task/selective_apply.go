package task

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"aid-updater/internal/artifact"
	"aid-updater/internal/backup"
	"aid-updater/internal/dbexec"
	"aid-updater/internal/manifest"
)

func (r *Runner) installedProductVersion() (string, error) {
	info := filepath.Join(filepath.Dir(r.cfg.Install.BackendJar), pkgBuildInfo)
	raw, err := os.ReadFile(info)
	if err != nil {
		return "", err
	}
	var record struct {
		Version string
	}
	if err := json.Unmarshal(raw, &record); err != nil || strings.TrimSpace(record.Version) == "" {
		return "", fmt.Errorf("已安装的产品版本记录不可读: %s", info)
	}
	return record.Version, nil
}

func (r *Runner) selectivePlan(m *manifest.Manifest, t *Task) (map[string]bool, map[string]string, error) {
	if m.ComponentRelease == nil || m.ProductVersion != t.TargetVersion {
		return nil, nil, nil
	}
	installed, err := r.installedProductVersion()
	if err != nil {
		return nil, nil, fmt.Errorf("读取已安装产品版本失败: %w", err)
	}
	if installed != t.SourceVersion {
		return nil, nil, fmt.Errorf("任务来源版本已过期: 已安装 %s，任务基于 %s", installed, t.SourceVersion)
	}
	scope, err := m.UpgradeComponents(installed, t.TargetVersion)
	if err != nil || scope == nil {
		return nil, nil, err
	}
	if m.Updater.Version != r.version {
		return nil, nil, fmt.Errorf("当前运行的升级器与目标清单不一致 (%s / %s)，请先更新升级器", r.version, m.Updater.Version)
	}
	sql, err := m.UpgradeMigrations(installed, t.TargetVersion)
	return scope, sql, err
}

func (r *Runner) stageSelectiveMigrations(ctx context.Context, root string, t *Task,
	release *manifest.ComponentRelease, migrations map[string]string) ([]string, error) {
	if len(migrations) == 0 {
		return nil, nil
	}
	dir := filepath.Join(root, pkgSQLDir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	for name, digest := range migrations {
		var sources []string
		for _, template := range release.MigrationSources {
			sources = append(sources, strings.ReplaceAll(template, "{file}", name))
		}
		if _, _, err := artifact.DownloadAndVerifyContext(ctx, sources, filepath.Join(dir, name), digest,
			time.Duration(r.cfg.DownloadTimeoutSeconds)*time.Second); err != nil {
			return nil, fmt.Errorf("获取签名迁移 %s 失败: %w", name, err)
		}
	}
	ordered, err := dbexec.PlanUpgrade(dir, t.SourceVersion, t.TargetVersion)
	if err != nil {
		return nil, err
	}
	if len(ordered) != len(migrations) {
		return nil, fmt.Errorf("迁移文件与签名清单不一致")
	}
	for _, name := range ordered {
		if _, exists := migrations[name]; !exists {
			return nil, fmt.Errorf("迁移未列入签名清单: %s", name)
		}
	}
	return ordered, nil
}

func (r *Runner) replaceSelectedArtifacts(root string, scope map[string]bool) error {
	if scope[manifest.ComponentServer] {
		jar, err := locateBackendJar(root)
		if err != nil {
			return err
		}
		if err := backup.CopyFile(jar, r.cfg.Install.BackendJar); err != nil {
			return fmt.Errorf("替换服务端失败: %w", err)
		}
	}
	if scope[manifest.ComponentAdmin] {
		if err := backup.ReplaceDir(filepath.Join(root, pkgAdminDir), r.cfg.Install.AdminDist); err != nil {
			return fmt.Errorf("替换后台管理端失败: %w", err)
		}
	}
	if scope[manifest.ComponentWeb] {
		if err := backup.ReplaceDir(filepath.Join(root, pkgWebDir), r.cfg.Install.WebDist); err != nil {
			return fmt.Errorf("替换 Web 失败: %w", err)
		}
	}
	return nil
}

func (r *Runner) commitSelectiveVersion(t *Task, release *manifest.ComponentRelease) error {
	path := filepath.Join(filepath.Dir(r.cfg.Install.BackendJar), pkgBuildInfo)
	raw, err := json.MarshalIndent(map[string]any{
		"product": "AID", "version": t.TargetVersion, "channel": "stable",
		"componentRevisions": release.Revisions,
	}, "", "  ")
	if err != nil {
		return err
	}
	return writeBytesAtomic(path, append(raw, '\n'), 0o644)
}

func (r *Runner) validateSelectedArtifacts(root string, scope map[string]bool, archive bool) error {
	for component, path := range map[string]string{
		manifest.ComponentWeb: pkgWebDir, manifest.ComponentAdmin: pkgAdminDir,
		manifest.ComponentServer: pkgBackendDir, manifest.ComponentDeployment: "installer",
		manifest.ComponentSQL: pkgSQLDir, manifest.ComponentUpdater: "updater",
	} {
		expected := scope[component] && component != manifest.ComponentUpdater && component != manifest.ComponentSQL
		info, err := os.Lstat(filepath.Join(root, path))
		if expected && (err != nil || !info.IsDir()) {
			return fmt.Errorf("按需发布包缺少组件 %s", component)
		}
		if !expected && !os.IsNotExist(err) {
			return fmt.Errorf("按需发布包包含计划外组件 %s", component)
		}
	}
	if archive && !fileExists(filepath.Join(root, pkgBuildInfo)) {
		return fmt.Errorf("按需发布包缺少构建记录")
	}
	if scope[manifest.ComponentServer] {
		if _, err := locateBackendJar(root); err != nil {
			return err
		}
	}
	if scope[manifest.ComponentAdmin] && (r.cfg.Install.AdminDist == "" ||
		!fileExists(filepath.Join(root, pkgAdminDir, "index.html"))) {
		return fmt.Errorf("管理端产物或部署目录缺失")
	}
	if scope[manifest.ComponentWeb] && (r.cfg.Install.WebDist == "" ||
		!fileExists(filepath.Join(root, pkgWebDir, "index.html")) ||
		!fileExists(filepath.Join(root, pkgWebDir, "200.html"))) {
		return fmt.Errorf("Web 产物或部署目录缺失")
	}
	return nil
}
