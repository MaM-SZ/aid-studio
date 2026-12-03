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
	"syscall"
	"time"

	"aid-updater/internal/backup"
)

const supervisedEnv = "AID_UPDATER_SUPERVISED"
const readinessEnv = "AID_UPDATER_STARTUP_ACK"
const newUpdaterStartupTimeout = 45 * time.Second

type updaterHandoff struct {
	binary string
}

func (h updaterHandoff) candidate() string { return h.binary + ".candidate" }
func (h updaterHandoff) previous() string  { return h.binary + ".previous" }
func (h updaterHandoff) pending() string   { return h.binary + ".pending" }
func (h updaterHandoff) ready() string     { return h.binary + ".ready" }

func stageSelfUpgrade(newBinary, taskID string) error {
	if os.Getenv(supervisedEnv) != "1" {
		return fmt.Errorf("当前升级器未由恢复监护进程启动，请先执行 aid setup-updater")
	}
	if !taskIDPattern.MatchString(taskID) {
		return fmt.Errorf("升级器交接任务编号非法")
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	self, err = filepath.EvalSymlinks(self)
	if err != nil {
		return err
	}
	h := updaterHandoff{binary: self}
	if _, err := os.Lstat(h.pending()); !os.IsNotExist(err) {
		return fmt.Errorf("已有升级器交接正在进行")
	}
	if err := backup.CopyFile(newBinary, h.candidate()); err != nil {
		return err
	}
	if err := os.Chmod(h.candidate(), 0o755); err != nil {
		_ = os.Remove(h.candidate())
		return err
	}
	if err := writeBytesAtomic(h.pending(), []byte(taskID), 0o600); err != nil {
		_ = os.Remove(h.candidate())
		return err
	}
	return nil
}

// AcknowledgeUpdaterStartup signals that the candidate reached the polling
// loop after loading its deployment and recovering interrupted tasks.
func AcknowledgeUpdaterStartup() error {
	path, taskID, ok := strings.Cut(os.Getenv(readinessEnv), "|")
	if !ok {
		return nil
	}
	if !filepath.IsAbs(path) || !taskIDPattern.MatchString(taskID) {
		return fmt.Errorf("升级器启动确认参数非法")
	}
	return writeBytesAtomic(path, []byte(taskID), 0o600)
}

// SuperviseUpdater runs from a stable executable outside the update target.
// The supervisor owns binary replacement and recovery even when the new
// updater cannot execute at all or stalls before it finishes startup.
func SuperviseUpdater(ctx context.Context, binary, configPath string) error {
	if !filepath.IsAbs(binary) {
		return fmt.Errorf("受监护升级器必须使用绝对路径")
	}
	return superviseUpdater(ctx, updaterHandoff{binary: binary}, configPath, newUpdaterStartupTimeout)
}

func superviseUpdater(ctx context.Context, h updaterHandoff, configPath string, startupTimeout time.Duration) error {
	for ctx.Err() == nil {
		taskID, err := readUpdaterHandoff(h.pending())
		if err != nil {
			return err
		}
		if taskID == "" {
			// A committed handoff may have been interrupted before file cleanup.
			if err := clearUpdaterHandoff(h); err != nil {
				return err
			}
			child, err := startUpdaterChild(h.binary, configPath, "")
			if err != nil {
				return err
			}
			select {
			case err = <-child.done:
				if ctx.Err() != nil {
					return nil
				}
				if next, readErr := readUpdaterHandoff(h.pending()); readErr != nil || next == "" {
					return errors.Join(err, readErr)
				}
			case <-ctx.Done():
				child.stop()
			}
			continue
		}
		if fileExists(h.previous()) {
			log.Printf("恢复中断的升级器交接 %s", taskID)
			if err := h.restore(); err != nil {
				return err
			}
			continue
		}
		if err := os.Link(h.binary, h.previous()); err != nil {
			return fmt.Errorf("保留当前升级器用于启动恢复: %w", err)
		}
		activateErr := os.Rename(h.candidate(), h.binary)
		if activateErr == nil {
			var child *updaterChild
			child, activateErr = startUpdaterChild(h.binary, configPath, h.ready()+"|"+taskID)
			if activateErr == nil {
				var alive bool
				alive, activateErr = child.awaitStartup(ctx, h.ready(), taskID, startupTimeout)
				if alive && activateErr == nil {
					if err := clearUpdaterHandoff(h); err != nil {
						child.stop()
						return err
					}
					select {
					case err := <-child.done:
						if next, readErr := readUpdaterHandoff(h.pending()); readErr != nil || next == "" {
							return errors.Join(err, readErr)
						}
					case <-ctx.Done():
						child.stop()
					}
					continue
				}
				if alive {
					child.stop()
				}
			}
		}
		log.Printf("升级器接管失败，恢复原程序 %s: %v", taskID, activateErr)
		if err := h.restore(); err != nil {
			return err
		}
	}
	return nil
}

func readUpdaterHandoff(path string) (string, error) {
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	id := string(data)
	if !taskIDPattern.MatchString(id) {
		return "", fmt.Errorf("升级器交接记录不可读")
	}
	return id, nil
}

func (h updaterHandoff) restore() error {
	if err := os.Rename(h.previous(), h.binary); err != nil {
		return fmt.Errorf("恢复上一升级器失败: %w", err)
	}
	return clearUpdaterHandoff(h)
}

func clearUpdaterHandoff(h updaterHandoff) error {
	// Removing the pending record commits the swap. A later restart may
	// safely remove an old executable left after that commit.
	for _, path := range []string{h.pending(), h.previous(), h.candidate(), h.ready()} {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}

type updaterChild struct {
	cmd  *exec.Cmd
	done chan error
}

func startUpdaterChild(binary, configPath, ack string) (*updaterChild, error) {
	cmd := exec.Command(binary, "-config", configPath)
	cmd.Env = environmentWithOverride(os.Environ(), supervisedEnv, "1")
	cmd.Env = environmentWithOverride(cmd.Env, readinessEnv, ack)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	child := &updaterChild{cmd: cmd, done: make(chan error, 1)}
	go func() { child.done <- cmd.Wait() }()
	return child, nil
}

func (c *updaterChild) awaitStartup(ctx context.Context, path, taskID string, timeout time.Duration) (alive bool, err error) {
	ticker := time.NewTicker(150 * time.Millisecond)
	defer ticker.Stop()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	for {
		select {
		case err := <-c.done:
			return false, fmt.Errorf("新进程在完成初始化前退出: %v", err)
		case <-ctx.Done():
			return true, ctx.Err()
		case <-timer.C:
			return true, fmt.Errorf("等待新升级器初始化超时")
		case <-ticker.C:
			if ack, err := os.ReadFile(path); err == nil && string(ack) == taskID {
				return true, nil
			}
		}
	}
}

func (c *updaterChild) stop() {
	_ = c.cmd.Process.Signal(syscall.SIGTERM)
	select {
	case <-c.done:
	case <-time.After(8 * time.Second):
		_ = c.cmd.Process.Kill()
		<-c.done
	}
}
