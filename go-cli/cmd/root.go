package cmd

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"

	"github.com/spf13/cobra"
)

const apiBase = "http://127.0.0.1:7001"

func apiURL(path string) string {
	return apiBase + path
}

func doJSON(method, path string, body any) (*http.Response, error) {
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, apiURL(path), r)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return http.DefaultClient.Do(req)
}

func printJSONResponse(resp *http.Response) {
	defer resp.Body.Close()
	var v any
	if err := json.NewDecoder(resp.Body).Decode(&v); err != nil {
		fmt.Fprintln(os.Stderr, "failed to decode response:", err)
		os.Exit(1)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	enc.Encode(v)
}

func checkError(resp *http.Response) {
	if resp.StatusCode >= 400 {
		defer resp.Body.Close()
		var e struct{ Error string }
		json.NewDecoder(resp.Body).Decode(&e)
		if e.Error != "" {
			fmt.Fprintln(os.Stderr, "error:", e.Error)
		} else {
			fmt.Fprintln(os.Stderr, "error: HTTP", resp.StatusCode)
		}
		os.Exit(1)
	}
}

var rootCmd = &cobra.Command{
	Use:   "omnidev",
	Short: "OmniDev CLI",
}

func Execute() {
	if err := rootCmd.Execute(); err != nil {
		os.Exit(1)
	}
}

func init() {
	rootCmd.AddCommand(
		runCmd,
		stopCmd,
		restartCmd,
		listCmd,
		outputCmd,
		createTabCmd,
		splitPaneCmd,
		bindPaneCmd,
	)
}

// ── run ──────────────────────────────────────────────────────────────────────

var runBackground bool

var runCmd = &cobra.Command{
	Use:   "run <id> <command>",
	Short: "Start a process and stream its output",
	Args:  cobra.ExactArgs(2),
	Run: func(cmd *cobra.Command, args []string) {
		id, command := args[0], args[1]
		body := map[string]string{"id": id, "command": command}
		resp, err := doJSON("POST", "/services/run", body)
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)

		if runBackground {
			resp.Body.Close()
			fmt.Printf("Process '%s' started in background.\n", id)
			return
		}

		defer resp.Body.Close()
		scanner := bufio.NewScanner(resp.Body)
		for scanner.Scan() {
			line := scanner.Text()
			if !strings.HasPrefix(line, "data: ") {
				continue
			}
			data := strings.TrimPrefix(line, "data: ")
			var event map[string]any
			if err := json.Unmarshal([]byte(data), &event); err != nil {
				fmt.Println(data)
				continue
			}
			switch event["type"] {
			case "log":
				fmt.Println(event["line"])
			case "exit":
				code, _ := event["exitCode"].(float64)
				if code != 0 {
					os.Exit(int(code))
				}
				return
			}
		}
	},
}

func init() {
	runCmd.Flags().BoolVarP(&runBackground, "background", "b", false, "Start in background (don't stream output)")
}

// ── stop ─────────────────────────────────────────────────────────────────────

var stopCmd = &cobra.Command{
	Use:   "stop <id>",
	Short: "Stop a running process",
	Args:  cobra.ExactArgs(1),
	Run: func(cmd *cobra.Command, args []string) {
		resp, err := doJSON("POST", "/services/"+args[0]+"/stop", nil)
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		printJSONResponse(resp)
	},
}

// ── restart ──────────────────────────────────────────────────────────────────

var restartCommand string

var restartCmd = &cobra.Command{
	Use:   "restart <id>",
	Short: "Restart a process (optionally with a new command)",
	Args:  cobra.ExactArgs(1),
	Run: func(cmd *cobra.Command, args []string) {
		body := map[string]any{}
		if restartCommand != "" {
			body["command"] = restartCommand
		}
		resp, err := doJSON("POST", "/services/"+args[0]+"/restart", body)
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		printJSONResponse(resp)
	},
}

func init() {
	restartCmd.Flags().StringVarP(&restartCommand, "command", "c", "", "New command to run")
}

// ── list ─────────────────────────────────────────────────────────────────────

var listCmd = &cobra.Command{
	Use:   "list",
	Short: "List all processes",
	Args:  cobra.NoArgs,
	Run: func(cmd *cobra.Command, args []string) {
		resp, err := http.Get(apiURL("/services"))
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		printJSONResponse(resp)
	},
}

// ── output ───────────────────────────────────────────────────────────────────

var outputLines int

var outputCmd = &cobra.Command{
	Use:   "output <id>",
	Short: "Get recent output lines from a process",
	Args:  cobra.ExactArgs(1),
	Run: func(cmd *cobra.Command, args []string) {
		url := fmt.Sprintf("%s/services/%s/output?lines=%d", apiBase, args[0], outputLines)
		resp, err := http.Get(url)
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		defer resp.Body.Close()
		var result struct {
			Lines []string `json:"lines"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		for _, line := range result.Lines {
			fmt.Println(line)
		}
	},
}

func init() {
	outputCmd.Flags().IntVarP(&outputLines, "lines", "n", 50, "Number of lines to return")
}

// ── create-tab ───────────────────────────────────────────────────────────────

var createTabCmd = &cobra.Command{
	Use:   "create-tab <name>",
	Short: "Create a new tab in the UI",
	Args:  cobra.ExactArgs(1),
	Run: func(cmd *cobra.Command, args []string) {
		resp, err := doJSON("POST", "/tabs", map[string]string{"name": args[0]})
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		printJSONResponse(resp)
	},
}

// ── split-pane ───────────────────────────────────────────────────────────────

var splitPaneCmd = &cobra.Command{
	Use:   "split-pane <pane-id> <horizontal|vertical>",
	Short: "Split a pane in the UI",
	Args:  cobra.ExactArgs(2),
	Run: func(cmd *cobra.Command, args []string) {
		resp, err := doJSON("POST", "/panes/"+args[0]+"/split", map[string]string{"direction": args[1]})
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		printJSONResponse(resp)
	},
}

// ── bind-pane ────────────────────────────────────────────────────────────────

var bindPaneCmd = &cobra.Command{
	Use:   "bind-pane <pane-id> <process-id>",
	Short: "Bind a pane to a process",
	Args:  cobra.ExactArgs(2),
	Run: func(cmd *cobra.Command, args []string) {
		resp, err := doJSON("POST", "/panes/"+args[0]+"/bind", map[string]string{"process_id": args[1]})
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		checkError(resp)
		printJSONResponse(resp)
	},
}
