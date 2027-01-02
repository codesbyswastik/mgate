import { render } from "preact";
import "@fontsource/selawik/400.css";
import "@fontsource/selawik/500.css";
import "@fontsource/selawik/600.css";
import "@fontsource/selawik/700.css";
import "@fluentui/web-components/web-components.js";
import { App } from "./App";
import "./style.css";

render(<App />, document.getElementById("app")!);
