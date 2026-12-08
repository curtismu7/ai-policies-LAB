// One case table shared by the old request builder and the consumer's id-only server adapter.
import { buildPresets } from "../../shared/consumerPresets.js";
export { buildPresets };

// Changes one character in the middle of the payload, so the signature no longer verifies.
export function tamper(token) {
  const [h, p, s] = String(token).split(".");
  if (!p) return token;
  const i = Math.floor(p.length / 2);
  return `${h}.${p.slice(0, i)}${p[i] === "A" ? "B" : "A"}${p.slice(i + 1)}.${s}`;
}
export const toForm = (p) => ({ claimsText: JSON.stringify(p.claims, null, 2), ttl: "60", token: "", route: p.request.route, tool: p.request.tool, argumentsText: p.request.argumentsText, headersText: p.request.headers ? JSON.stringify(p.request.headers) : "", approvalRef: "", simulatedReply: p.request.simulatedReply || "", labFault: p.request.labFault || "" });
