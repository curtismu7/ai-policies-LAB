// Local-test-only recording bootstrap. Never imported by main.jsx, App.jsx or a production module.
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import agent from './agent-run/agent.js';
import './styles/standalone-ui.css';
import './top-menu/top-menu.css';
import './agent-run/agent-run.css';
import './story/story.css';
import './evidence/evidence.css';
import './recordings/recording-badge.css';
import './components/JsonPane.css';
import './components/VerifyMark.css';
import './app.css';

function TestRecordingApp() {
  const [recording, setRecording] = useState(null);
  const agentAdapter = useMemo(() => ({
    ...agent,
    post(path, body) {
      return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ ok: r.ok, status: r.status, ...(await r.json()) }));
    },
  }), []);
  return <App agent={agentAdapter} allowSignIn messagingHref={null} recording={recording} setRecording={setRecording} recordingError={null} />;
}
createRoot(document.getElementById('root')).render(<TestRecordingApp />);
