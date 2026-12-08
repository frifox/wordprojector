//go:build windows

package update

import (
	"os/exec"
	"syscall"
)

// detach lets the started program go on when this one quits.
func detach(cmd *exec.Cmd) {
	// No HideWindow: it makes Windows hide the first window the new program shows (its startup info says "hidden"), so a restart
	// whose main window is not maximised came up with no window at all (it showed only in the task manager).
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000 | 0x00000200} // CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
}
