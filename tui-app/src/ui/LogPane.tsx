import { For, createMemo } from "solid-js"
import { store } from "../store"
import type { ScrollBoxRenderable } from "@opentui/core"

interface LogPaneProps {
  paneId: string
  serviceId: string | null
  focused: boolean
  onScrollboxReady?: (sb: ScrollBoxRenderable) => void
}

export function LogPane(props: LogPaneProps) {
  const service = createMemo(() =>
    props.serviceId ? store.services[props.serviceId] : null,
  )

  const stateColor = () => {
    switch (service()?.state) {
      case "running": return "#44ff44"
      case "crashed": return "#ff4444"
      case "stopped": return "#888888"
      default: return "#888888"
    }
  }

  return (
    <box flexDirection="column" flexGrow={1} width="100%">
      <box height={1} paddingX={1} backgroundColor="#111111" flexDirection="row" alignItems="center">
        {service() ? (
          <box flexDirection="row">
            <text fg={stateColor()}>● </text>
            <text fg="#cccccc">{service()!.id}</text>
            <text fg={stateColor()}> ({service()!.state})</text>
          </box>
        ) : (
          <text fg="#444444">empty pane</text>
        )}
      </box>
      <scrollbox
        ref={(sb: ScrollBoxRenderable) => props.onScrollboxReady?.(sb)}
        flexGrow={1}
        width="100%"
        stickyScroll={true}
        stickyStart="bottom"
        viewportCulling={true}
        scrollbarOptions={{ showArrows: false }}
      >
        {service() ? (
          <For each={service()!.lines}>
            {(line) => (
              <text fg="#cccccc" width="100%">
                {line}
              </text>
            )}
          </For>
        ) : (
          <text fg="#333333" padding={1}>No service bound</text>
        )}
      </scrollbox>
    </box>
  )
}
