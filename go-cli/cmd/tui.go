package cmd

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"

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
		tuiPath := os.Getenv("OMNIDEV_TUI_PATH")
		if tuiPath == "" {
			exe, err := os.Executable()
			if err != nil {
				fmt.Fprintln(os.Stderr, "error: cannot determine executable path:", err)
				os.Exit(1)
			}
			// binary lives at <repo>/go-cli/omnidev (or similar), tui-app is at <repo>/tui-app
			repoRoot := filepath.Dir(filepath.Dir(exe))
			tuiPath = filepath.Join(repoRoot, "tui-app", "src", "index.tsx")
		}

		if _, err := os.Stat(tuiPath); os.IsNotExist(err) {
			fmt.Fprintf(os.Stderr, "error: tui-app not found at %s\n", tuiPath)
			fmt.Fprintln(os.Stderr, "Set OMNIDEV_TUI_PATH to the path of tui-app/src/index.tsx")
			os.Exit(1)
		}

		bunPath, err := findBun()
		if err != nil {
			fmt.Fprintln(os.Stderr, "error: bun not found in PATH or ~/.bun/bin/bun")
			fmt.Fprintln(os.Stderr, "Install bun from https://bun.sh")
			os.Exit(1)
		}

		// Run bun from tui-app/ so bunfig.toml (which sets up @opentui/solid preload) is loaded.
		tuiDir := filepath.Dir(filepath.Dir(tuiPath))
		proc := exec.Command(bunPath, tuiPath)
		proc.Dir = tuiDir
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

func findBun() (string, error) {
	if path, err := exec.LookPath("bun"); err == nil {
		return path, nil
	}
	// fallback: ~/.bun/bin/bun
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	candidate := filepath.Join(home, ".bun", "bin", "bun")
	if runtime.GOOS == "windows" {
		candidate += ".exe"
	}
	if _, err := os.Stat(candidate); err == nil {
		return candidate, nil
	}
	return "", fmt.Errorf("bun not found")
}

func init() {
	rootCmd.AddCommand(tuiCmd)
}
