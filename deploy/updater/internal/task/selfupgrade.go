package task

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"aid-updater/internal/artifact"
	"aid-updater/internal/manifest"
)

// runSelfUpgrade 升级器自升级：拉清单选平台制品→下载校验→解压→原子自替换。
// 成功后由主循环退出进程，systemd(Restart=always) 拉起新版本。
func (r *Runner) runSelfUpgrade(t *Task) (result error) {
	if os.Getenv(supervisedEnv) != "1" {
		return fmt.Errorf("当前升级器未启用接管恢复，请先执行 aid setup-updater")
	}
	if strings.TrimSpace(t.ManifestURL) == "" {
		return fmt.Errorf("任务缺少更新清单地址")
	}
	r.reportProgress(t, 8, "检查升级器", "正在获取签名清单并选择当前架构制品")
	m, err := manifest.Fetch(t.ManifestURL, 30*time.Second)
	if err != nil {
		return err
	}
	updaterInfo, err := m.SelectUpdaterForVersion(t.TargetVersion)
	if err != nil {
		return err
	}
	pkg, err := updaterInfo.SelectUpdaterPackage()
	if err != nil {
		return err
	}

	archivePath := filepath.Join(r.cfg.WorkDir, fmt.Sprintf("updater-%s.tar.gz", t.TaskID))
	extractDir := filepath.Join(r.cfg.WorkDir, fmt.Sprintf("updater-extract-%s", t.TaskID))
	defer func() {
		result = errors.Join(result, r.cleanupVersionTaskWork(t))
	}()

	r.reportProgress(t, 25, "下载升级器", "正在下载并校验升级器制品")
	sources := append([]string{pkg.URL}, pkg.Mirrors...)
	if _, _, err := artifact.DownloadAndVerify(sources, archivePath, pkg.SHA256,
		time.Duration(r.cfg.DownloadTimeoutSeconds)*time.Second); err != nil {
		return fmt.Errorf("下载升级器失败: %w", err)
	}
	r.reportProgress(t, 65, "校验升级器", "制品校验通过，正在解压")
	if err := artifact.ExtractTarGz(archivePath, extractDir); err != nil {
		return fmt.Errorf("解压升级器失败: %w", err)
	}
	newBinary, err := locateUpdaterBinary(extractDir)
	if err != nil {
		return err
	}

	if err := verifyStagedUpdaterVersion(newBinary, updaterInfo.Version); err != nil {
		return err
	}
	r.reportProgress(t, 85, "替换升级器", "正在暂存已验签的新升级器")
	if err := stageSelfUpgrade(newBinary, t.TaskID); err != nil {
		return err
	}
	r.reportProgress(t, 98, "重启升级器", "新版本已暂存，等待监护进程接管")
	log.Printf("已暂存升级器 %s，进程即将由监护进程接管", updaterInfo.Version)
	return nil
}

func verifyStagedUpdaterVersion(path, expected string) error {
	if err := os.Chmod(path, 0o755); err != nil {
		return fmt.Errorf("升级器制品权限设置失败: %w", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	output, err := exec.CommandContext(ctx, path, "-version").Output()
	if err != nil {
		return fmt.Errorf("升级器制品无法报告版本: %w", err)
	}
	if actual := strings.TrimSpace(string(output)); actual != expected {
		return fmt.Errorf("升级器制品版本与已验签清单不符: %s / %s", actual, expected)
	}
	return nil
}

// locateUpdaterBinary 在解压目录内定位升级器可执行文件。
func locateUpdaterBinary(dir string) (string, error) {
	var found string
	err := filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		name := strings.ToLower(d.Name())
		if name == "aid-updater" || name == "aid-updater.exe" {
			found = path
			return filepath.SkipAll
		}
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("查找升级器可执行文件失败: %w", err)
	}
	if found == "" {
		return "", fmt.Errorf("升级器包内未找到 aid-updater 可执行文件")
	}
	return found, nil
}
