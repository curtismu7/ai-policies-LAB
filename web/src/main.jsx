import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles/standalone-ui.css";
import "./top-menu/top-menu.css";
import "./agent-run/agent-run.css";
import "./story/story.css";
import "./evidence/evidence.css";
import "./recordings/recording-badge.css";
import "./components/JsonPane.css";
import "./components/VerifyMark.css";
import "./app.css";

createRoot(document.getElementById("root")).render(<App />);
