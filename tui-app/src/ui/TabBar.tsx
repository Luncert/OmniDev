import { For } from "solid-js"
import { store, setStore } from "../store"

export function TabBar() {
  return (
    <box
      flexDirection="row"
      width="100%"
      height={1}
      backgroundColor="#1a1a2e"
    >
      <For each={store.tabs}>
        {(tab) => {
          const isActive = () => tab.id === store.activeTabId
          return (
            <box
              paddingX={2}
              backgroundColor={isActive() ? "#4a4a8a" : "#1a1a2e"}
            >
              <text fg={isActive() ? "#ffffff" : "#888888"}>
                {tab.name}
              </text>
            </box>
          )
        }}
      </For>
    </box>
  )
}
