import { checkPortFree, startServer } from "./server"
import { render } from "@opentui/solid"
import { App } from "./ui/App"

const PORT = 7001

await checkPortFree(PORT)
startServer(PORT)

render(() => <App />, { exitOnCtrlC: false })
