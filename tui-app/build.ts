import solidPlugin from "@opentui/solid/bun-plugin"

// Default to current platform; CI passes TARGET env var per matrix job.
const targetMap: Record<string, string> = {
  "darwin-arm64":  "bun-darwin-arm64",
  "darwin-x64":    "bun-darwin-x64",
  "windows-x64":   "bun-windows-x64",
  "windows-arm64": "bun-windows-arm64",
  "linux-x64":     "bun-linux-x64",
  "linux-arm64":   "bun-linux-arm64",
}

const platformKey = process.env["TARGET"] ?? (() => {
  const os = process.platform === "darwin" ? "darwin"
    : process.platform === "win32" ? "windows"
    : "linux"
  const arch = process.arch === "arm64" ? "arm64" : "x64"
  return `${os}-${arch}`
})()

const bunTarget = targetMap[platformKey]
if (!bunTarget) {
  console.error(`Unknown platform: ${platformKey}`)
  process.exit(1)
}

const ext = platformKey.startsWith("windows") ? ".exe" : ""
const outfile = `../dist/${platformKey}/omnidev-tui${ext}`

console.log(`Building ${platformKey} → ${outfile}`)
await Bun.build({
  entrypoints: ["./src/index.tsx"],
  plugins: [solidPlugin],
  compile: { target: bunTarget as Parameters<typeof Bun.build>[0]["compile"] extends { target?: infer T } ? T : never, outfile },
})
