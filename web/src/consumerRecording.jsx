// Lab-owned criterion 30 adapter; the shared evidence column and recording kit stay byte-for-byte pinned.
import { cloneElement, useEffect, useRef, useState } from "react";
import RecordingBadge, { isRecorded } from "./recordings/RecordingBadge";

function SaveRecording({ caseId, runKey, started, complete }) {
  const [error, setError] = useState("");
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { setError(""); }, [runKey]);
  const save = async () => {
    if (!started || !complete) return;
    setError("");
    try {
      const response = await fetch("/api/recordings/capture", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ useCase: `consumer-${caseId}` }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError(body.error || `The recording could not be saved (HTTP ${response.status}).`); return; }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = `consumer-${caseId}.json`; link.style.display = "none";
      document.body.appendChild(link); link.click(); link.remove();
      timer.current = setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch { setError("The lab server did not answer; the recording was not saved."); }
  };
  return <><button type="button" className="evcol__act" data-testid="save-recording" aria-disabled={started && complete ? undefined : "true"} title={started && complete ? "Download a scrubbed file to review; the server never writes it into the repo." : "Run a named request in Real before saving a local recording."} onClick={save}>Save as recording</button><span className="evcol__save-error" role="status" data-testid="recording-error">{error}</span></>;
}

export default function ConsumerRecording({ evidence, hops = [], selected, runKey, real = false, caseId, started, complete }) {
  const hop = hops.find((h) => h.n === selected);
  return cloneElement(evidence, {
    headerExtra: <>{evidence.props.headerExtra}{isRecorded(hops[0]) && <RecordingBadge recordedAt={hops[0].recordedAt} />}{real && <SaveRecording caseId={caseId} runKey={runKey} started={started} complete={complete} />}</>,
    lead: <>{evidence.props.lead}{isRecorded(hop) && <div data-testid="step-recording-proof"><RecordingBadge recordedAt={hop.recordedAt} /></div>}</>,
  });
}
