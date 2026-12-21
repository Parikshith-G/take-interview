import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import { ThemeProvider } from "./context/ThemeContext";
import App from "./App";
import { initSuiteWakeup } from "./services/suiteWakeup";

// Send background wake-up calls to all 4 sister backends
initSuiteWakeup();

createRoot(document.getElementById("root")).render(
  <ThemeProvider>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </ThemeProvider>,
);
