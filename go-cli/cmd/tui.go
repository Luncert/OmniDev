package cmd

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"

	"github.com/spf13/cobra"
)

var tuiCmd = &cobra.Command{
	Use:   "tui",
	Short: "Launch OmniDev TUI (terminal UI)",
	Long: `Launch the OmniDev terminal UI. The TUI manages services independently
and exposes the same HTTP API on port 7001 as the Desktop App.
Do not run the TUI while the Desktop App is open.`,
	Args: cobra.NoArgs,
	Run: func(cmd *cobra.Command, args []string) {
		var proc *exec.Cmd

		// 1. OMNIDEV_TUI_PATH env override
		if path := os.Getenv("OMNIDEV_TUI_PATH"); path != "" {
			if filepath.Ext(path) == ".tsx" {
				proc = bunCmd(path)
			} else {
				proc = exec.Command(path)
			}
		}

		// 2. omnidev-tui binary alongside omnidev binary (production layout)
		if proc == nil {
			exe, err := os.Executable()
			if err == nil {
				candidate := filepath.Join(filepath.Dir(exe), "omnidev-tui")
				if _, err := os.Stat(candidate); err == nil {
					proc = exec.Command(candidate)
				}
			}
		}

		// 3. dev layout: <repo>/tui-app/src/index.tsx via bun
		if proc == nil {
			exe, err := os.Executable()
			if err == nil {
				tsxPath := filepath.Join(filepath.Dir(exe), "..", "tui-app", "src", "index.tsx")
				if _, err := os.Stat(tsxPath); err == nil {
					proc = bunCmd(tsxPath)
				}
			}
		}

		if proc == nil {
			fmt.Fprintln(os.Stderr, "error: omnidev-tui not found")
			fmt.Fprintln(os.Stderr, "Set OMNIDEV_TUI_PATH to the binary or index.tsx path")
			os.Exit(1)
		}

		proc.Stdin = os.Stdin
		proc.Stdout = os.Stdout
		proc.Stderr = os.Stderr

		if err := proc.Run(); err != nil {
			if exitErr, ok := err.(*exec.ExitError); ok {
				os.Exit(exitErr.ExitCode())
			}
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
	},
}

// bunCmd runs index.tsx via bun from tui-app/ so bunfig.toml is picked up.
func bunCmd(tsxPath string) *exec.Cmd {
	bunPath, err := findBun()
	if err != nil {
		fmt.Fprintln(os.Stderr, "error: bun not found — install from https://bun.sh or use a compiled omnidev-tui binary")
		os.Exit(1)
	}
	abs, _ := filepath.Abs(tsxPath)
	cmd := exec.Command(bunPath, abs)
	cmd.Dir = filepath.Dir(filepath.Dir(abs)) // tui-app/
	return cmd
}

func findBun() (string, error) {
	if path, err := exec.LookPath("bun"); err == nil {
		return path, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	candidate := filepath.Join(home, ".bun", "bin", "bun")
	if _, err := os.Stat(candidate); err == nil {
		return candidate, nil
	}
	return "", fmt.Errorf("bun not found")
}

func init() {
	rootCmd.AddCommand(tuiCmd)
}
